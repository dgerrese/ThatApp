package server

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

type searchBody struct {
	Results []issueHitDTO        `json:"results"`
	Errors  []instanceFailureDTO `json:"errors"`
}

func searchIssues(t *testing.T, srv *Server, query string) (*httptest.ResponseRecorder, searchBody) {
	t.Helper()

	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/issues/search?q="+query, nil))

	var body searchBody
	if rec.Code == http.StatusOK {
		if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
			t.Fatalf("decoding %s: %v", rec.Body.String(), err)
		}
	}

	return rec, body
}

func TestSearchReturnsHitsFromEveryInstance(t *testing.T) {
	srv, db, sealer := newServerWithStore(t)
	first := jiraSearchServer(t, "WORK", http.StatusOK, 0)
	second := jiraSearchServer(t, "PERS", http.StatusOK, 0)
	seedInstance(t, db, sealer, "Work", "https://work.atlassian.net", first.URL)
	seedInstance(t, db, sealer, "Personal", "https://personal.atlassian.net", second.URL)

	rec, body := searchIssues(t, srv, "security")

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
	}
	if len(body.Results) != 2 {
		t.Fatalf("got %d results, want one per instance", len(body.Results))
	}
	if body.Results[0].InstanceName != "Work" || body.Results[1].InstanceName != "Personal" {
		t.Errorf("results = %+v, want them labelled and in store order", body.Results)
	}
	if body.Results[0].URL != "https://work.atlassian.net/browse/WORK-1" {
		t.Errorf("url = %q, want the browse URL", body.Results[0].URL)
	}
	// The hue the browser paints a result's dot with keys off this index.
	if body.Results[0].InstancePosition != 0 || body.Results[1].InstancePosition != 1 {
		t.Errorf("instancePosition = %d/%d, want 0/1 matching display order",
			body.Results[0].InstancePosition, body.Results[1].InstancePosition)
	}
	if len(body.Errors) != 0 {
		t.Errorf("errors = %+v, want none", body.Errors)
	}
}

// The floor the browser debounces to, enforced server-side so a hand-made
// request cannot fan a one-character query across every site.
func TestSearchUnderTwoCharactersReachesNoInstance(t *testing.T) {
	srv, db, sealer := newServerWithStore(t)
	jiraSrv := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		t.Errorf("a one-character query reached Jira at %s", r.URL.Path)
	}))
	t.Cleanup(jiraSrv.Close)
	seedInstance(t, db, sealer, "Work", "https://work.atlassian.net", jiraSrv.URL)

	rec, body := searchIssues(t, srv, "s")

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
	}
	if len(body.Results) != 0 || len(body.Errors) != 0 {
		t.Errorf("body = %+v, want both arrays empty", body)
	}
	// The view iterates both without a null check.
	if !strings.Contains(rec.Body.String(), `"results":[]`) ||
		!strings.Contains(rec.Body.String(), `"errors":[]`) {
		t.Errorf("body = %s, want empty arrays rather than null", rec.Body.String())
	}
}

// A single CJK glyph is one rune but three UTF-8 bytes; counting bytes would
// clear the floor and fan this out to every instance, precisely what the floor
// exists to stop.
func TestSearchUnderTwoCharactersCountsRunesNotBytes(t *testing.T) {
	srv, db, sealer := newServerWithStore(t)
	jiraSrv := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		t.Errorf("a one-rune query reached Jira at %s", r.URL.Path)
	}))
	t.Cleanup(jiraSrv.Close)
	seedInstance(t, db, sealer, "Work", "https://work.atlassian.net", jiraSrv.URL)

	rec, body := searchIssues(t, srv, "情")

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
	}
	if len(body.Results) != 0 || len(body.Errors) != 0 {
		t.Errorf("body = %+v, want both arrays empty", body)
	}
}

func TestSearchReportsAFailingInstanceBesideTheOthersResults(t *testing.T) {
	srv, db, sealer := newServerWithStore(t)
	// Delayed on purpose: with both at zero the failing goroutine cancels its
	// sibling only after that sibling has stored its result, and this test would
	// pass while the property it names is broken.
	good := jiraSearchServer(t, "WORK", http.StatusOK, 150*time.Millisecond)
	bad := jiraSearchServer(t, "PERS", http.StatusUnauthorized, 0)
	seedInstance(t, db, sealer, "Work", "https://work.atlassian.net", good.URL)
	seedInstance(t, db, sealer, "Personal", "https://personal.atlassian.net", bad.URL)

	rec, body := searchIssues(t, srv, "security")

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
	}
	if len(body.Results) != 1 {
		t.Errorf("got %d results, want 1; a sibling's failure blanked it", len(body.Results))
	}
	if len(body.Errors) != 1 || body.Errors[0].InstanceName != "Personal" {
		t.Fatalf("errors = %+v, want Personal named", body.Errors)
	}
	if body.Errors[0].Error.Code != "credentials_rejected" {
		t.Errorf("code = %q, want credentials_rejected", body.Errors[0].Error.Code)
	}
}

func jiraSearchAndIssueServer(t *testing.T, issueStatus int) *httptest.Server {
	t.Helper()

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasPrefix(r.URL.Path, "/rest/api/3/issue/"):
			if issueStatus != http.StatusOK {
				w.WriteHeader(issueStatus)
				return
			}
			_, _ = w.Write([]byte(`{"key":"WORK-1","fields":{"summary":"Exact hit",` +
				`"status":{"name":"To Do"},` +
				`"timetracking":{"originalEstimateSeconds":28800,"timeSpentSeconds":3600}}}`))
		case r.URL.Path == "/rest/api/3/search/jql":
			_, _ = w.Write([]byte(`{"issues":[{"key":"WORK-1","fields":{` +
				`"summary":"Text hit","status":{"name":"To Do"}}}]}`))
		default:
			t.Errorf("unexpected path %q", r.URL.Path)
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(srv.Close)

	return srv
}

// key = "..." is a JQL error when the project does not exist, so a key-shaped
// query goes through the single-issue lookup instead, where a miss costs
// nothing.
//
// The stub's issue and search endpoints return the same key with different
// summaries ("Exact hit" vs "Text hit"), so this proves three things at once:
// the key lookup actually ran (nothing else could produce "Exact hit"), it
// leads its instance's results, and the dedupe kept that copy rather than the
// text search's.
func TestSearchListsAnExactKeyHitOnce(t *testing.T) {
	for _, query := range []string{"WORK-1", "work-1"} {
		t.Run(query, func(t *testing.T) {
			srv, db, sealer := newServerWithStore(t)
			jiraSrv := jiraSearchAndIssueServer(t, http.StatusOK)
			seedInstance(t, db, sealer, "Work", "https://work.atlassian.net", jiraSrv.URL)

			_, body := searchIssues(t, srv, query)

			if len(body.Results) != 1 {
				t.Fatalf("got %d results, want the exact hit listed once", len(body.Results))
			}
			if body.Results[0].Key != "WORK-1" {
				t.Errorf("key = %q, want WORK-1", body.Results[0].Key)
			}
			if body.Results[0].Summary != "Exact hit" {
				t.Errorf("summary = %q, want the issue lookup's copy to lead and survive dedupe",
					body.Results[0].Summary)
			}
		})
	}
}

func TestSearchIgnoresAKeyLookupThatMisses(t *testing.T) {
	srv, db, sealer := newServerWithStore(t)
	jiraSrv := jiraSearchAndIssueServer(t, http.StatusNotFound)
	seedInstance(t, db, sealer, "Work", "https://work.atlassian.net", jiraSrv.URL)

	_, body := searchIssues(t, srv, "WORK-1")

	if len(body.Errors) != 0 {
		t.Errorf("errors = %+v; a key that is not here is an ordinary answer", body.Errors)
	}
	if len(body.Results) != 1 {
		t.Errorf("got %d results, want the summary match still returned", len(body.Results))
	}
}

// The stub 400s a JQL carrying a key clause, the way a real instance that does
// not hold the project does — reproducing the bug Critical 1 fixed, where
// SearchText's own key clause turned a cold-load off-list lookup into a
// failure for every instance that does not hold the key. With the exact
// lookup missing and the JQL clean, the instance must still answer with its
// summary hits and no entry in errors.
func TestSearchOnAKeyLookupMissStillReturnsSummaryHits(t *testing.T) {
	srv, db, sealer := newServerWithStore(t)
	jiraSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasPrefix(r.URL.Path, "/rest/api/3/issue/"):
			w.WriteHeader(http.StatusNotFound)
		case r.URL.Path == "/rest/api/3/search/jql":
			var decoded struct {
				JQL string `json:"jql"`
			}
			if err := json.NewDecoder(r.Body).Decode(&decoded); err != nil {
				t.Errorf("decoding the request: %v", err)
			}
			if strings.Contains(decoded.JQL, "key") {
				w.WriteHeader(http.StatusBadRequest)
				return
			}
			_, _ = w.Write([]byte(`{"issues":[{"key":"OTHER-9","fields":{` +
				`"summary":"Text hit","status":{"name":"To Do"}}}]}`))
		default:
			t.Errorf("unexpected path %q", r.URL.Path)
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(jiraSrv.Close)
	seedInstance(t, db, sealer, "Work", "https://work.atlassian.net", jiraSrv.URL)

	_, body := searchIssues(t, srv, "RIDGE-5140")

	if len(body.Errors) != 0 {
		t.Errorf("errors = %+v, want none; a key clause must not reach an instance lacking the project",
			body.Errors)
	}
	if len(body.Results) != 1 || body.Results[0].Key != "OTHER-9" {
		t.Errorf("results = %+v, want the instance's summary hit", body.Results)
	}
}

// A key-shaped query returns the exact hit and the text hit for one key with
// different summaries; only the deduplicated hit list may reach the cache.
func TestSearchFillsTheIssueCache(t *testing.T) {
	srv, db, sealer := newServerWithStore(t)
	jiraSrv := jiraSearchAndIssueServer(t, http.StatusOK)
	inst := seedInstance(t, db, sealer, "Work", "https://work.atlassian.net", jiraSrv.URL)

	searchIssues(t, srv, "WORK-1")

	if got := weekSummaryOf(t, srv, db, inst.ID, "WORK-1"); got != "Exact hit" {
		t.Errorf("week summary = %q, want %q", got, "Exact hit")
	}
	requireCachedFigures(t, db, inst.ID, "WORK-1")
}

func TestSearchGroupsInTheManualOrder(t *testing.T) {
	srv, db, sealer := newServerWithStore(t)
	first := seedInstance(t, db, sealer, "First", "", jiraSearchAndIssueServer(t, http.StatusOK).URL)
	second := seedInstance(t, db, sealer, "Second", "", jiraSearchAndIssueServer(t, http.StatusOK).URL)
	if err := db.SetInstanceOrder(context.Background(), []int64{second.ID, first.ID}); err != nil {
		t.Fatalf("reordering: %v", err)
	}
	chooseHue(t, db, first, 40)

	_, body := searchIssues(t, srv, "security")

	if len(body.Results) != 2 {
		t.Fatalf("got %d results, want one per instance", len(body.Results))
	}
	r0, r1 := body.Results[0], body.Results[1]
	if r0.InstanceID != second.ID || r1.InstanceID != first.ID {
		t.Errorf("instance ids = %d, %d; want %d, %d", r0.InstanceID, r1.InstanceID, second.ID, first.ID)
	}
	if r0.InstanceColourSlot != 1 || r1.InstanceColourSlot != 0 {
		t.Errorf("instanceColourSlot = %d, %d; want 1, 0", r0.InstanceColourSlot, r1.InstanceColourSlot)
	}
	if hueText(r0.InstanceColourHue) != "<nil>" || hueText(r1.InstanceColourHue) != "40" {
		t.Errorf("instanceColourHue = %s, %s; want <nil>, 40", hueText(r0.InstanceColourHue), hueText(r1.InstanceColourHue))
	}
}
