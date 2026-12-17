package server

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/dgerrese/ThatApp/internal/crypto"
	"github.com/dgerrese/ThatApp/internal/jira"
	"github.com/dgerrese/ThatApp/internal/store"
)

// jiraSiteServer stands in for a whole Jira site: the unauthenticated
// tenant-info endpoint and the authenticated /myself endpoint. myselfStatus
// chooses whether the credentials are accepted.
func jiraSiteServer(t *testing.T, myselfStatus int) *httptest.Server {
	t.Helper()

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/_edge/tenant_info":
			_, _ = w.Write([]byte(`{"cloudId":"7c41e2b6"}`))
		case "/rest/api/3/myself":
			if myselfStatus != http.StatusOK {
				w.WriteHeader(myselfStatus)
				return
			}
			_, _ = w.Write([]byte(`{"accountId":"5b10a2","displayName":"Dion","active":true}`))
		default:
			// The trap: a search answers an unauthenticated caller happily.
			_, _ = w.Write([]byte(`{"issues":[],"isLast":true}`))
		}
	}))
	t.Cleanup(srv.Close)

	return srv
}

// pointAtSite makes both tenant-info resolution and the resolved API base land
// on the stub site.
func pointAtSite(srv *Server, site *httptest.Server) {
	srv.clients.http = site.Client()
	srv.clients.apiBaseFor = func(string) string { return site.URL }
}

func postInstance(t *testing.T, srv *Server, body string) *httptest.ResponseRecorder {
	t.Helper()

	req := httptest.NewRequest(http.MethodPost, "/api/instances", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)

	return rec
}

func TestPostInstanceStoresAVerifiedSite(t *testing.T) {
	srv, db, _ := newServerWithStore(t)
	site := jiraSiteServer(t, http.StatusOK)
	pointAtSite(srv, site)

	rec := postInstance(t, srv, `{
		"name":"Work","siteUrl":"`+site.URL+`",
		"email":"me@example.com","token":"secret"}`)

	if rec.Code != http.StatusCreated {
		t.Fatalf("status = %d, want %d; body %s", rec.Code, http.StatusCreated, rec.Body)
	}

	var got instanceDTO
	if err := json.NewDecoder(rec.Body).Decode(&got); err != nil {
		t.Fatalf("decoding body: %v", err)
	}
	if got.Name != "Work" {
		t.Errorf("name = %q, want Work", got.Name)
	}
	if got.APIBaseURL == "" {
		t.Error("apiBaseUrl is empty; creating an instance must resolve it")
	}
	if got.ColourSlot != 0 {
		t.Errorf("first colourSlot = %d, want 0", got.ColourSlot)
	}

	second := postInstance(t, srv, `{
		"name":"Home","siteUrl":"`+site.URL+`",
		"email":"me@example.com","token":"secret"}`)
	var secondDTO instanceDTO
	if err := json.NewDecoder(second.Body).Decode(&secondDTO); err != nil {
		t.Fatalf("decoding the second body: %v", err)
	}
	if secondDTO.ColourSlot != 1 {
		t.Errorf("second colourSlot = %d, want 1", secondDTO.ColourSlot)
	}

	stored, err := db.Instance(context.Background(), got.ID)
	if err != nil {
		t.Fatalf("Instance() returned error: %v", err)
	}
	if len(stored.TokenEnc) == 0 {
		t.Error("stored token is empty")
	}
}

// The trap, at the HTTP boundary: a site that answers searches with 200 and
// /myself with 401 must not produce a stored instance.
func TestPostInstanceRefusesCredentialsJiraRejects(t *testing.T) {
	srv, db, _ := newServerWithStore(t)
	site := jiraSiteServer(t, http.StatusUnauthorized)
	pointAtSite(srv, site)

	rec := postInstance(t, srv, `{
		"name":"Work","siteUrl":"`+site.URL+`",
		"email":"me@example.com","token":"wrong"}`)

	if rec.Code != http.StatusUnauthorized {
		t.Errorf("status = %d, want %d; body %s", rec.Code, http.StatusUnauthorized, rec.Body)
	}

	var body errorBody
	if err := json.NewDecoder(rec.Body).Decode(&body); err != nil {
		t.Fatalf("decoding body: %v", err)
	}
	if body.Code != "credentials_rejected" {
		t.Errorf("code = %q, want credentials_rejected", body.Code)
	}

	instances, err := db.Instances(context.Background())
	if err != nil {
		t.Fatalf("Instances() returned error: %v", err)
	}
	if len(instances) != 0 {
		t.Errorf("stored %d instances, want 0: an unverified instance must not persist", len(instances))
	}
}

func TestPostInstanceRejectsBadRequests(t *testing.T) {
	site := jiraSiteServer(t, http.StatusOK)

	cases := map[string]struct {
		body     string
		wantCode string
	}{
		"missing name":     {body: `{"siteUrl":"URL","email":"me@example.com","token":"t"}`, wantCode: "invalid_name"},
		"blank name":       {body: `{"name":"  ","siteUrl":"URL","email":"me@example.com","token":"t"}`, wantCode: "invalid_name"},
		"missing site URL": {body: `{"name":"Work","email":"me@example.com","token":"t"}`, wantCode: "invalid_site_url"},
		"malformed site":   {body: `{"name":"Work","siteUrl":"not-a-url","email":"me@example.com","token":"t"}`, wantCode: "invalid_site_url"},
		"missing email":    {body: `{"name":"Work","siteUrl":"URL","token":"t"}`, wantCode: "invalid_email"},
		"missing token":    {body: `{"name":"Work","siteUrl":"URL","email":"me@example.com"}`, wantCode: "missing_token"},
	}

	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			srv, db, _ := newServerWithStore(t)
			pointAtSite(srv, site)

			rec := postInstance(t, srv, strings.ReplaceAll(tc.body, "URL", site.URL))

			if rec.Code != http.StatusBadRequest {
				t.Fatalf("status = %d, want %d; body %s", rec.Code, http.StatusBadRequest, rec.Body)
			}
			var body errorBody
			if err := json.NewDecoder(rec.Body).Decode(&body); err != nil {
				t.Fatalf("decoding body: %v", err)
			}
			if body.Code != tc.wantCode {
				t.Errorf("code = %q, want %q", body.Code, tc.wantCode)
			}

			instances, err := db.Instances(context.Background())
			if err != nil {
				t.Fatalf("Instances() returned error: %v", err)
			}
			if len(instances) != 0 {
				t.Errorf("stored %d instances, want 0", len(instances))
			}
		})
	}
}

func TestPostInstanceReportsAnUnreadableSiteAsBadGateway(t *testing.T) {
	srv, _, _ := newServerWithStore(t)

	rec := postInstance(t, srv, `{
		"name":"Work","siteUrl":"http://127.0.0.1:1",
		"email":"me@example.com","token":"secret"}`)

	if rec.Code != http.StatusBadGateway {
		t.Fatalf("status = %d, want %d; body %s", rec.Code, http.StatusBadGateway, rec.Body)
	}
	var body errorBody
	if err := json.NewDecoder(rec.Body).Decode(&body); err != nil {
		t.Fatalf("decoding body: %v", err)
	}
	if body.Code != "tenant_unreadable" {
		t.Errorf("code = %q, want tenant_unreadable", body.Code)
	}
}

func TestGetInstancesNeverReturnsTheToken(t *testing.T) {
	srv, db, sealer := newServerWithStore(t)

	sealed, err := sealer.Seal("super-secret-token")
	if err != nil {
		t.Fatalf("sealing: %v", err)
	}
	if _, err := db.CreateInstance(context.Background(), store.InstanceInput{
		Name: "Work", SiteURL: "https://example.atlassian.net",
		APIBaseURL: "https://api.atlassian.com/ex/jira/7c41e2b6",
		Email:      "me@example.com", TokenEnc: sealed,
	}); err != nil {
		t.Fatalf("CreateInstance() returned error: %v", err)
	}

	req := httptest.NewRequest(http.MethodGet, "/api/instances", nil)
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
	}

	raw := rec.Body.String()
	for _, forbidden := range []string{"super-secret-token", "token", "TokenEnc", "apiToken"} {
		if bytes.Contains([]byte(raw), []byte(forbidden)) {
			t.Errorf("response mentions %q; it must carry no token in any form:\n%s", forbidden, raw)
		}
	}

	var list instanceListDTO
	if err := json.NewDecoder(strings.NewReader(raw)).Decode(&list); err != nil {
		t.Fatalf("decoding body: %v", err)
	}
	got := list.Instances
	if len(got) != 1 {
		t.Fatalf("returned %d instances, want 1", len(got))
	}
	// CB#5 needs this for issue links.
	if got[0].SiteURL != "https://example.atlassian.net" {
		t.Errorf("siteUrl = %q, want the stored site URL", got[0].SiteURL)
	}
}

func TestGetInstancesWithNoneIsAnEmptyList(t *testing.T) {
	srv, _, _ := newServerWithStore(t)

	req := httptest.NewRequest(http.MethodGet, "/api/instances", nil)
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)

	// null would make the frontend branch before it can iterate.
	if got, want := strings.TrimSpace(rec.Body.String()), `{"instances":[],"nextColourSlot":0}`; got != want {
		t.Errorf("body = %q, want %q", got, want)
	}
}

func putInstanceOrder(t *testing.T, srv *Server, body string) *httptest.ResponseRecorder {
	t.Helper()

	req := httptest.NewRequest(http.MethodPut, "/api/instances/order", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)

	return rec
}

// seedThreeInstances stores three instances and returns their ids in creation
// order, so their colour slots are 0, 1 and 2.
func seedThreeInstances(t *testing.T, db *store.Store, sealer *crypto.Sealer) (a, b, c int64) {
	t.Helper()

	site := jiraSiteServer(t, http.StatusOK)
	ids := make([]int64, 3)
	for i := range ids {
		ids[i] = seedInstanceAtSite(t, db, sealer, site).ID
	}

	return ids[0], ids[1], ids[2]
}

func TestPutInstanceOrder(t *testing.T) {
	cases := map[string]struct {
		body       string // A, B and C stand for the three ids
		wantStatus int
		wantCode   string
		wantOrder  string
	}{
		"a permutation": {body: `{"ids":[C,A,B]}`, wantStatus: http.StatusNoContent, wantOrder: "CAB"},
		"missing id":    {body: `{"ids":[C,A]}`, wantStatus: http.StatusBadRequest, wantCode: "invalid_order", wantOrder: "ABC"},
		"duplicate id":  {body: `{"ids":[C,A,A]}`, wantStatus: http.StatusBadRequest, wantCode: "invalid_order", wantOrder: "ABC"},
		"unknown id":    {body: `{"ids":[C,A,999]}`, wantStatus: http.StatusBadRequest, wantCode: "invalid_order", wantOrder: "ABC"},
		"no ids":        {body: `{}`, wantStatus: http.StatusBadRequest, wantCode: "invalid_order", wantOrder: "ABC"},
		"not JSON":      {body: `{`, wantStatus: http.StatusBadRequest, wantCode: "invalid_json", wantOrder: "ABC"},
		"empty body":    {body: ``, wantStatus: http.StatusBadRequest, wantCode: "invalid_json", wantOrder: "ABC"},
	}

	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			srv, db, sealer := newServerWithStore(t)
			a, b, c := seedThreeInstances(t, db, sealer)
			idOf := map[rune]int64{'A': a, 'B': b, 'C': c}
			body := strings.NewReplacer(
				"A", strconv.FormatInt(a, 10), "B", strconv.FormatInt(b, 10), "C", strconv.FormatInt(c, 10),
			).Replace(tc.body)

			rec := putInstanceOrder(t, srv, body)

			if rec.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d; body %s", rec.Code, tc.wantStatus, rec.Body)
			}
			if tc.wantCode == "" {
				if rec.Body.Len() != 0 {
					t.Errorf("body = %q, want empty", rec.Body)
				}
			} else {
				var got errorBody
				if err := json.NewDecoder(rec.Body).Decode(&got); err != nil {
					t.Fatalf("decoding body: %v", err)
				}
				if got.Code != tc.wantCode {
					t.Errorf("code = %q, want %q", got.Code, tc.wantCode)
				}
			}

			instances, err := db.Instances(context.Background())
			if err != nil {
				t.Fatalf("Instances() returned error: %v", err)
			}
			var gotOrder, wantOrder []int64
			for _, inst := range instances {
				gotOrder = append(gotOrder, inst.ID)
			}
			for _, r := range tc.wantOrder {
				wantOrder = append(wantOrder, idOf[r])
			}
			if !slices.Equal(gotOrder, wantOrder) {
				t.Errorf("stored order = %v, want %v", gotOrder, wantOrder)
			}
		})
	}
}

// "Survives another browser": the GET shares nothing with the PUT but the store.
func TestPutThenGetInstancesKeepsTheOrder(t *testing.T) {
	srv, db, sealer := newServerWithStore(t)
	a, b, c := seedThreeInstances(t, db, sealer)

	put := putInstanceOrder(t, srv, fmt.Sprintf(`{"ids":[%d,%d,%d]}`, c, a, b))
	if put.Code != http.StatusNoContent {
		t.Fatalf("PUT status = %d, want %d; body %s", put.Code, http.StatusNoContent, put.Body)
	}

	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/instances", nil))

	var got instanceListDTO
	if err := json.NewDecoder(rec.Body).Decode(&got); err != nil {
		t.Fatalf("decoding body: %v", err)
	}
	var ids []int64
	var slots []int
	for _, inst := range got.Instances {
		ids = append(ids, inst.ID)
		slots = append(slots, inst.ColourSlot)
	}
	if want := []int64{c, a, b}; !slices.Equal(ids, want) {
		t.Errorf("ids = %v, want %v", ids, want)
	}
	if want := []int{2, 0, 1}; !slices.Equal(slots, want) {
		t.Errorf("colourSlots = %v, want %v", slots, want)
	}
	if got.NextColourSlot != 3 {
		t.Errorf("nextColourSlot = %d, want 3", got.NextColourSlot)
	}
}

func seedInstanceAtSite(t *testing.T, db *store.Store, sealer *crypto.Sealer, site *httptest.Server) *store.Instance {
	t.Helper()

	sealed, err := sealer.Seal("secret")
	if err != nil {
		t.Fatalf("sealing: %v", err)
	}
	inst, err := db.CreateInstance(context.Background(), store.InstanceInput{
		Name: "Work", SiteURL: site.URL, APIBaseURL: site.URL,
		Email: "me@example.com", TokenEnc: sealed,
	})
	if err != nil {
		t.Fatalf("CreateInstance() returned error: %v", err)
	}

	return inst
}

func patchInstance(t *testing.T, srv *Server, id int64, body string) *httptest.ResponseRecorder {
	t.Helper()

	req := httptest.NewRequest(http.MethodPatch,
		"/api/instances/"+strconv.FormatInt(id, 10), strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)

	return rec
}

func TestPatchInstanceWithoutATokenKeepsTheStoredOne(t *testing.T) {
	srv, db, sealer := newServerWithStore(t)
	site := jiraSiteServer(t, http.StatusOK)
	pointAtSite(srv, site)
	seedInstanceAtSite(t, db, sealer, site)
	// The second instance, so its colour slot (1) cannot pass as a zero value.
	inst := seedInstanceAtSite(t, db, sealer, site)
	before := inst.TokenEnc

	rec := patchInstance(t, srv, inst.ID, `{
		"name":"Renamed","siteUrl":"`+site.URL+`","email":"me@example.com"}`)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d; body %s", rec.Code, http.StatusOK, rec.Body)
	}
	var patched instanceDTO
	if err := json.NewDecoder(rec.Body).Decode(&patched); err != nil {
		t.Fatalf("decoding body: %v", err)
	}
	if patched.ColourSlot != 1 {
		t.Errorf("colourSlot = %d, want 1", patched.ColourSlot)
	}

	after, err := db.Instance(context.Background(), inst.ID)
	if err != nil {
		t.Fatalf("Instance() returned error: %v", err)
	}
	if after.Name != "Renamed" {
		t.Errorf("name = %q, want Renamed", after.Name)
	}
	if !bytes.Equal(after.TokenEnc, before) {
		t.Error("stored token changed; a PATCH with no token must keep it")
	}
}

// Every write re-verifies, with no exception for a rename. This is the test that
// catches an "unless only the name changed" shortcut being reintroduced.
func TestPatchInstanceVerifiesEvenWhenOnlyTheNameChanges(t *testing.T) {
	srv, db, sealer := newServerWithStore(t)
	good := jiraSiteServer(t, http.StatusOK)
	inst := seedInstanceAtSite(t, db, sealer, good)

	// Jira now rejects the stored credential.
	bad := jiraSiteServer(t, http.StatusUnauthorized)
	if err := db.UpdateInstance(context.Background(), inst.ID, store.InstanceInput{
		Name: inst.Name, SiteURL: bad.URL, APIBaseURL: bad.URL,
		Email: inst.Email, TokenEnc: inst.TokenEnc,
	}); err != nil {
		t.Fatalf("UpdateInstance() returned error: %v", err)
	}
	pointAtSite(srv, bad)

	rec := patchInstance(t, srv, inst.ID, `{
		"name":"Renamed","siteUrl":"`+bad.URL+`","email":"me@example.com"}`)

	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, want %d; body %s", rec.Code, http.StatusUnauthorized, rec.Body)
	}

	after, err := db.Instance(context.Background(), inst.ID)
	if err != nil {
		t.Fatalf("Instance() returned error: %v", err)
	}
	if after.Name == "Renamed" {
		t.Error("the rename persisted despite the identity check failing")
	}
}

func TestPatchInstanceRejectsAMissingID(t *testing.T) {
	srv, _, _ := newServerWithStore(t)

	rec := patchInstance(t, srv, 404, `{"name":"X","siteUrl":"https://x.atlassian.net","email":"me@example.com"}`)

	if rec.Code != http.StatusNotFound {
		t.Errorf("status = %d, want %d", rec.Code, http.StatusNotFound)
	}
}

// PATCH validates its body through the same decodeInstanceRequest as POST; this
// proves the handler actually routes through it rather than a diverging copy.
func TestPatchInstanceRejectsAMalformedSiteURL(t *testing.T) {
	srv, db, sealer := newServerWithStore(t)
	site := jiraSiteServer(t, http.StatusOK)
	inst := seedInstanceAtSite(t, db, sealer, site)

	rec := patchInstance(t, srv, inst.ID, `{"name":"Renamed","siteUrl":"not-a-url","email":"me@example.com"}`)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want %d; body %s", rec.Code, http.StatusBadRequest, rec.Body)
	}
	var body errorBody
	if err := json.NewDecoder(rec.Body).Decode(&body); err != nil {
		t.Fatalf("decoding body: %v", err)
	}
	if body.Code != "invalid_site_url" {
		t.Errorf("code = %q, want invalid_site_url", body.Code)
	}

	after, err := db.Instance(context.Background(), inst.ID)
	if err != nil {
		t.Fatalf("Instance() returned error: %v", err)
	}
	if after.Name == "Renamed" {
		t.Error("the rename persisted despite the malformed site URL")
	}
}

// The cascade itself is covered in package store, where a child row can be
// inserted directly. This asserts only what the handler adds: the row goes, and
// the response is a 204.
func TestDeleteInstanceRemovesTheRow(t *testing.T) {
	srv, db, sealer := newServerWithStore(t)
	site := jiraSiteServer(t, http.StatusOK)
	inst := seedInstanceAtSite(t, db, sealer, site)

	req := httptest.NewRequest(http.MethodDelete,
		"/api/instances/"+strconv.FormatInt(inst.ID, 10), nil)
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)

	if rec.Code != http.StatusNoContent {
		t.Fatalf("status = %d, want %d; body %s", rec.Code, http.StatusNoContent, rec.Body)
	}

	instances, err := db.Instances(context.Background())
	if err != nil {
		t.Fatalf("Instances() returned error: %v", err)
	}
	if len(instances) != 0 {
		t.Errorf("instances remaining = %d, want 0", len(instances))
	}
}

// Deleting must not require Jira: there is nothing left to verify.
func TestDeleteInstanceWorksWithJiraUnreachable(t *testing.T) {
	srv, db, sealer := newServerWithStore(t)
	site := jiraSiteServer(t, http.StatusOK)
	inst := seedInstanceAtSite(t, db, sealer, site)
	site.Close()

	req := httptest.NewRequest(http.MethodDelete,
		"/api/instances/"+strconv.FormatInt(inst.ID, 10), nil)
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)

	if rec.Code != http.StatusNoContent {
		t.Errorf("status = %d, want %d; body %s", rec.Code, http.StatusNoContent, rec.Body)
	}
}

func testConnection(t *testing.T, srv *Server, id int64) *httptest.ResponseRecorder {
	t.Helper()

	req := httptest.NewRequest(http.MethodPost,
		"/api/instances/"+strconv.FormatInt(id, 10)+"/test", nil)
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)

	return rec
}

func TestConnectionTestReportsTheIdentity(t *testing.T) {
	srv, db, sealer := newServerWithStore(t)
	site := jiraSiteServer(t, http.StatusOK)
	pointAtSite(srv, site)
	inst := seedInstanceAtSite(t, db, sealer, site)

	rec := testConnection(t, srv, inst.ID)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d; body %s", rec.Code, http.StatusOK, rec.Body)
	}
	var got connectionTestDTO
	if err := json.NewDecoder(rec.Body).Decode(&got); err != nil {
		t.Fatalf("decoding body: %v", err)
	}
	if got.AccountID != "5b10a2" {
		t.Errorf("accountId = %q, want 5b10a2", got.AccountID)
	}
	if got.DisplayName != "Dion" {
		t.Errorf("displayName = %q, want Dion", got.DisplayName)
	}
}

// The trap, stated exactly as CB#22 framed it: a stub that answers search/jql with
// 200 {"issues": []} and /myself with 401 must make the test FAIL.
func TestConnectionTestFailsWhenOnlyMyselfRejects(t *testing.T) {
	srv, db, sealer := newServerWithStore(t)
	site := jiraSiteServer(t, http.StatusUnauthorized)
	pointAtSite(srv, site)
	inst := seedInstanceAtSite(t, db, sealer, site)

	rec := testConnection(t, srv, inst.ID)

	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, want %d; a search-based test would have passed here", rec.Code, http.StatusUnauthorized)
	}
	var body errorBody
	if err := json.NewDecoder(rec.Body).Decode(&body); err != nil {
		t.Fatalf("decoding body: %v", err)
	}
	if body.Code != "credentials_rejected" {
		t.Errorf("code = %q, want credentials_rejected", body.Code)
	}
}

// 401 versus 502: a rejected credential is the user's to fix, an unreachable
// host is not.
func TestConnectionTestDistinguishesUnreachableFromRejected(t *testing.T) {
	srv, db, sealer := newServerWithStore(t)
	site := jiraSiteServer(t, http.StatusOK)
	pointAtSite(srv, site)
	inst := seedInstanceAtSite(t, db, sealer, site)
	site.Close()

	rec := testConnection(t, srv, inst.ID)

	if rec.Code != http.StatusBadGateway {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusBadGateway)
	}
	var body errorBody
	if err := json.NewDecoder(rec.Body).Decode(&body); err != nil {
		t.Fatalf("decoding body: %v", err)
	}
	if body.Code != "instance_unreachable" {
		t.Errorf("code = %q, want instance_unreachable", body.Code)
	}
}

// A 404 from /myself means the site answered but this account has no access
// to the Jira product on it — a realistic wrong-account misconfiguration, not
// a server fault.
func TestConnectionTestReportsAccountNotFoundAsBadGateway(t *testing.T) {
	srv, db, sealer := newServerWithStore(t)
	site := jiraSiteServer(t, http.StatusNotFound)
	pointAtSite(srv, site)
	inst := seedInstanceAtSite(t, db, sealer, site)

	rec := testConnection(t, srv, inst.ID)

	if rec.Code != http.StatusBadGateway {
		t.Fatalf("status = %d, want %d; body %s", rec.Code, http.StatusBadGateway, rec.Body)
	}
	var body errorBody
	if err := json.NewDecoder(rec.Body).Decode(&body); err != nil {
		t.Fatalf("decoding body: %v", err)
	}
	if body.Code != "account_not_found" {
		t.Errorf("code = %q, want account_not_found", body.Code)
	}
}

// A status writeInstanceError does not recognize (418 here) falls to the
// default branch, which must not leak the underlying error's text — that text
// carries the request path and the Jira response body.
func TestConnectionTestHidesTheUnderlyingErrorOnAnUnmappedStatus(t *testing.T) {
	srv, db, sealer := newServerWithStore(t)
	site := jiraSiteServer(t, http.StatusTeapot)
	pointAtSite(srv, site)
	inst := seedInstanceAtSite(t, db, sealer, site)

	rec := testConnection(t, srv, inst.ID)

	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, want %d; body %s", rec.Code, http.StatusInternalServerError, rec.Body)
	}
	var body errorBody
	if err := json.NewDecoder(rec.Body).Decode(&body); err != nil {
		t.Fatalf("decoding body: %v", err)
	}
	if body.Code != "unexpected" {
		t.Errorf("code = %q, want unexpected", body.Code)
	}
	if strings.Contains(body.Message, "/rest/api/3/myself") || strings.Contains(body.Message, site.URL) {
		t.Errorf("message = %q, leaks the underlying error's request detail", body.Message)
	}
}

func TestConnectionTestRejectsAMissingID(t *testing.T) {
	srv, _, _ := newServerWithStore(t)

	if rec := testConnection(t, srv, 404); rec.Code != http.StatusNotFound {
		t.Errorf("status = %d, want %d", rec.Code, http.StatusNotFound)
	}
}

// CB#79: what Jira said is only useful if something records it. Every mapped
// failure — classified or not — is logged once with the request, the status
// and Jira's own body, and never with the credentials that made the request.
func TestInstanceErrorForLogsWhatJiraSaid(t *testing.T) {
	cases := []struct {
		name     string
		status   int
		body     string
		wantCode string
	}{
		{"a 401", http.StatusUnauthorized, `{"code":401,"message":"Unauthorized; scope does not match"}`, "credentials_rejected"},
		{"a 403", http.StatusForbidden, `{"errorMessages":["You do not have permission"]}`, "permission_denied"},
		{"a 404", http.StatusNotFound, `{"errorMessages":["Issue does not exist"]}`, "account_not_found"},
		{"a 429", http.StatusTooManyRequests, `{"message":"slow down"}`, "rate_limited"},
		{"a 5xx", http.StatusBadGateway, `upstream exploded`, "instance_unreachable"},
		{"an unmapped status", http.StatusTeapot, `short and stout`, "unexpected"},
		{"a multi-line body", http.StatusBadGateway, "<html>\r\n<body>502 Bad Gateway</body>\n</html>", "instance_unreachable"},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			jiraSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(tc.status)
				_, _ = w.Write([]byte(tc.body))
			}))
			t.Cleanup(jiraSrv.Close)

			client, err := jira.New(jiraSrv.URL, "me@example.com", "s3cret-token")
			if err != nil {
				t.Fatalf("building the client: %v", err)
			}
			_, jiraErr := client.Myself(context.Background())
			if jiraErr == nil {
				t.Fatal("Myself() succeeded against a failing server")
			}

			var logged bytes.Buffer
			previous := log.Writer()
			log.SetOutput(&logged)
			t.Cleanup(func() { log.SetOutput(previous) })

			_, code, _ := instanceErrorFor(jiraErr)

			if code != tc.wantCode {
				t.Errorf("code = %q, want %q (the response contract must not move)", code, tc.wantCode)
			}
			line := logged.String()
			if n := strings.Count(line, "\n"); n != 1 {
				t.Errorf("logged %d lines, want exactly 1: %q", n, line)
			}
			// A body carrying its own newlines (e.g. a proxy's HTML error page)
			// is flattened in the log line, so it no longer appears verbatim;
			// every other row's body has no newline and must still appear as-is.
			wants := []string{"/rest/api/3/myself", strconv.Itoa(tc.status)}
			if !strings.Contains(tc.body, "\n") {
				wants = append(wants, tc.body)
			}
			for _, want := range wants {
				if !strings.Contains(line, want) {
					t.Errorf("log line %q does not contain %q", line, want)
				}
			}
			for _, secret := range []string{"me@example.com", "s3cret-token"} {
				if strings.Contains(line, secret) {
					t.Errorf("log line %q leaks %q", line, secret)
				}
			}
		})
	}
}

func TestInstanceErrorForTellsTheUserWhatToDo(t *testing.T) {
	cases := []struct {
		name        string
		status      int
		retryAfter  string
		wantStatus  int
		wantCode    string
		wantMessage string
	}{
		{
			"a 401", http.StatusUnauthorized, "",
			http.StatusUnauthorized, "credentials_rejected",
			"Jira did not accept the API token for this request; check the token and its scopes",
		},
		{
			"a 403", http.StatusForbidden, "",
			http.StatusForbidden, "permission_denied",
			"your Jira account lacks permission for this",
		},
		{
			"a 429 with a one-second wait", http.StatusTooManyRequests, "1",
			http.StatusServiceUnavailable, "rate_limited",
			"Jira is rate-limiting requests; try again in 1 second",
		},
		{
			"a 429 with a 30-second wait", http.StatusTooManyRequests, "30",
			http.StatusServiceUnavailable, "rate_limited",
			"Jira is rate-limiting requests; try again in 30 seconds",
		},
		{
			"a 429 with a 90-second wait rounds up to minutes", http.StatusTooManyRequests, "90",
			http.StatusServiceUnavailable, "rate_limited",
			"Jira is rate-limiting requests; try again in 2 minutes",
		},
		{
			"a 429 with no usable wait", http.StatusTooManyRequests, "",
			http.StatusServiceUnavailable, "rate_limited",
			"Jira is rate-limiting requests; try again shortly",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			jiraSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				if tc.retryAfter != "" {
					w.Header().Set("Retry-After", tc.retryAfter)
				}
				w.WriteHeader(tc.status)
			}))
			t.Cleanup(jiraSrv.Close)

			client, err := jira.New(jiraSrv.URL, "me@example.com", "s3cret-token")
			if err != nil {
				t.Fatalf("building the client: %v", err)
			}
			_, jiraErr := client.Myself(context.Background())
			if jiraErr == nil {
				t.Fatal("Myself() succeeded against a failing server")
			}

			status, code, message := instanceErrorFor(jiraErr)

			if status != tc.wantStatus {
				t.Errorf("status = %d, want %d", status, tc.wantStatus)
			}
			if code != tc.wantCode {
				t.Errorf("code = %q, want %q", code, tc.wantCode)
			}
			if message != tc.wantMessage {
				t.Errorf("message = %q, want %q", message, tc.wantMessage)
			}
		})
	}
}

func TestWaitPhrase(t *testing.T) {
	cases := []struct {
		wait time.Duration
		want string
	}{
		{1 * time.Second, "1 second"},
		{time.Duration(59.4 * float64(time.Second)), "1 minute"},
		{60 * time.Second, "1 minute"},
		{61 * time.Second, "2 minutes"},
		{90 * time.Second, "2 minutes"},
	}

	for _, tc := range cases {
		t.Run(tc.want+"/"+tc.wait.String(), func(t *testing.T) {
			if got := waitPhrase(tc.wait); got != tc.want {
				t.Errorf("waitPhrase(%v) = %q, want %q", tc.wait, got, tc.want)
			}
		})
	}
}

// The issue search cancels its in-flight fetch on every debounced keystroke
// (that-issue-search.ts), and leaving Today/Week mid-fan-out does the same:
// neither is Jira failing, so instanceErrorFor must not log either.
func TestInstanceErrorForDoesNotLogACancelledRequest(t *testing.T) {
	jiraSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"accountId":"5b10a2","displayName":"Dion","active":true}`))
	}))
	t.Cleanup(jiraSrv.Close)

	client, err := jira.New(jiraSrv.URL, "me@example.com", "s3cret-token")
	if err != nil {
		t.Fatalf("building the client: %v", err)
	}

	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	_, jiraErr := client.Myself(ctx)
	if jiraErr == nil {
		t.Fatal("Myself() succeeded against an already-cancelled context")
	}
	if !errors.Is(jiraErr, context.Canceled) {
		t.Fatalf("Myself() error %v does not wrap context.Canceled", jiraErr)
	}

	var logged bytes.Buffer
	previous := log.Writer()
	log.SetOutput(&logged)
	t.Cleanup(func() { log.SetOutput(previous) })

	_, code, _ := instanceErrorFor(jiraErr)

	if code != "instance_unreachable" {
		t.Errorf("code = %q, want instance_unreachable (a cancelled request classifies the same as today)", code)
	}
	if logged.Len() != 0 {
		t.Errorf("logged %q; a cancelled request must not be logged", logged.String())
	}
}

// countingJiraSite is jiraSiteServer with a count of every request it answers,
// so a test can prove a save contacted the site not at all.
func countingJiraSite(t *testing.T, myselfStatus int) (*httptest.Server, *atomic.Int64) {
	t.Helper()

	inner := jiraSiteServer(t, myselfStatus)
	var count atomic.Int64
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		count.Add(1)
		inner.Config.Handler.ServeHTTP(w, r)
	}))
	t.Cleanup(srv.Close)

	return srv, &count
}

func hueText(hue *int) string {
	if hue == nil {
		return "<nil>"
	}
	return strconv.Itoa(*hue)
}

// instanceBody builds a POST or PATCH body. An empty token or hue is left out;
// hue is the raw JSON for colourHue.
func instanceBody(t *testing.T, name, siteURL, email, token, hue string) string {
	t.Helper()

	body := map[string]any{"name": name, "siteUrl": siteURL, "email": email}
	if token != "" {
		body["token"] = token
	}
	if hue != "" {
		body["colourHue"] = json.RawMessage(hue)
	}
	encoded, err := json.Marshal(body)
	if err != nil {
		t.Fatalf("encoding body: %v", err)
	}

	return string(encoded)
}

func setStoredHue(t *testing.T, db *store.Store, inst *store.Instance, hue int) {
	t.Helper()

	if err := db.UpdateInstance(context.Background(), inst.ID, store.InstanceInput{
		Name: inst.Name, SiteURL: inst.SiteURL, APIBaseURL: inst.APIBaseURL,
		Email: inst.Email, TokenEnc: inst.TokenEnc, ColourHue: intPtr(hue),
	}); err != nil {
		t.Fatalf("UpdateInstance() returned error: %v", err)
	}
}

func storedHue(t *testing.T, db *store.Store, id int64) *int {
	t.Helper()

	inst, err := db.Instance(context.Background(), id)
	if err != nil {
		t.Fatalf("Instance() returned error: %v", err)
	}

	return inst.ColourHue
}

func TestInstanceColourHueValidation(t *testing.T) {
	cases := []struct {
		raw      string // "" leaves colourHue out
		accepted bool
	}{
		{"", true},
		{"0", true},
		{"5", true},
		{"40", true},
		{"355", true},
		{"-5", false},
		{"2", false},
		{"42", false},
		{"357", false},
		{"360", false},
		{"40.5", false},
		{"40.0", false},
		{"1e1", false},
		{`"40"`, false},
		{"null", false},
		{"true", false},
	}
	for _, tc := range cases {
		label := tc.raw
		if label == "" {
			label = "absent"
		}
		// What an accepted request stores, before the verb decides what absent means.
		var sent *int
		if tc.raw != "" && tc.accepted {
			n, err := strconv.Atoi(tc.raw)
			if err != nil {
				t.Fatalf("row %s: %v", tc.raw, err)
			}
			sent = intPtr(n)
		}

		for _, verb := range []string{http.MethodPost, http.MethodPatch} {
			t.Run(verb+" "+label, func(t *testing.T) {
				srv, db, sealer := newServerWithStore(t)
				site := jiraSiteServer(t, http.StatusOK)
				pointAtSite(srv, site)
				seeded := seedInstanceAtSite(t, db, sealer, site)
				setStoredHue(t, db, seeded, 25)

				var rec *httptest.ResponseRecorder
				wantStatus, want, id := http.StatusCreated, sent, int64(0)
				if verb == http.MethodPost {
					rec = postInstance(t, srv, instanceBody(t, "Home", site.URL, "me@example.com", "secret", tc.raw))
				} else {
					rec = patchInstance(t, srv, seeded.ID, instanceBody(t, "Work", site.URL, "me@example.com", "", tc.raw))
					wantStatus, id = http.StatusOK, seeded.ID
					if tc.raw == "" {
						want = intPtr(25)
					}
				}

				if !tc.accepted {
					if rec.Code != http.StatusBadRequest {
						t.Fatalf("status = %d, want %d; body %s", rec.Code, http.StatusBadRequest, rec.Body)
					}
					var body errorBody
					if err := json.NewDecoder(rec.Body).Decode(&body); err != nil {
						t.Fatalf("decoding body: %v", err)
					}
					if body.Code != "invalid_colour_hue" {
						t.Errorf("code = %q, want invalid_colour_hue", body.Code)
					}
					all, err := db.Instances(context.Background())
					if err != nil {
						t.Fatalf("Instances() returned error: %v", err)
					}
					if len(all) != 1 {
						t.Errorf("Instances() holds %d rows, want only the seeded one", len(all))
					}
					if got := hueText(storedHue(t, db, seeded.ID)); got != "25" {
						t.Errorf("seeded hue = %s after a refused request, want 25", got)
					}
					return
				}

				if rec.Code != wantStatus {
					t.Fatalf("status = %d, want %d; body %s", rec.Code, wantStatus, rec.Body)
				}
				if id == 0 {
					var created instanceDTO
					if err := json.NewDecoder(rec.Body).Decode(&created); err != nil {
						t.Fatalf("decoding body: %v", err)
					}
					id = created.ID
				}
				if got := hueText(storedHue(t, db, id)); got != hueText(want) {
					t.Errorf("stored hue = %s, want %s", got, hueText(want))
				}
			})
		}
	}
}

func TestPatchInstanceColourOnly(t *testing.T) {
	const (
		anyRequests = -1
		noRequests  = 0
		someRequest = 1
	)
	cases := []struct {
		name                   string
		bodyName, email, token string
		siteSuffix             string
		newSite                bool // siteUrl is a second, counting fake
		hue                    string
		myself                 int
		closed                 bool
		status                 int
		requests               int
		wantHue                *int
		wantName               string
		colourOnly             bool
	}{
		{
			name: "colour only, Jira unreachable", bodyName: "Work", hue: "40", closed: true,
			status: http.StatusOK, requests: anyRequests, wantHue: intPtr(40), wantName: "Work", colourOnly: true,
		},
		{
			name: "colour only makes no request", bodyName: "Work", hue: "40",
			status: http.StatusOK, requests: noRequests, wantHue: intPtr(40), wantName: "Work", colourOnly: true,
		},
		{
			name: "colour only, name with spaces", bodyName: "  Work  ", hue: "0",
			status: http.StatusOK, requests: noRequests, wantHue: intPtr(0), wantName: "Work", colourOnly: true,
		},
		{
			name: "colour and a rename", bodyName: "Renamed", hue: "40",
			status: http.StatusOK, requests: someRequest, wantHue: intPtr(40), wantName: "Renamed",
		},
		{
			name: "colour and a token", bodyName: "Work", token: "secret", hue: "40",
			status: http.StatusOK, requests: someRequest, wantHue: intPtr(40), wantName: "Work",
		},
		{
			name: "colour and a new email", bodyName: "Work", email: "other@example.com", hue: "40",
			status: http.StatusOK, requests: someRequest, wantHue: intPtr(40), wantName: "Work",
		},
		{
			name: "colour and a new site", bodyName: "Work", newSite: true, hue: "40",
			status: http.StatusOK, requests: anyRequests, wantHue: intPtr(40), wantName: "Work",
		},
		{
			name: "colour only, site with a trailing slash", bodyName: "Work", siteSuffix: "/", hue: "40",
			status: http.StatusOK, requests: noRequests, wantHue: intPtr(40), wantName: "Work", colourOnly: true,
		},
		{
			name: "no hue, nothing changed", bodyName: "Work",
			status: http.StatusOK, requests: someRequest, wantHue: nil, wantName: "Work",
		},
		{
			name: "colour and a rename, Jira rejecting", bodyName: "Renamed", hue: "40", myself: http.StatusUnauthorized,
			status: http.StatusUnauthorized, requests: anyRequests, wantHue: nil, wantName: "Work",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			srv, db, sealer := newServerWithStore(t)
			myself := tc.myself
			if myself == 0 {
				myself = http.StatusOK
			}
			site, count := countingJiraSite(t, myself)
			pointAtSite(srv, site)
			seeded := seedInstanceAtSite(t, db, sealer, site)
			if tc.closed {
				site.Close()
			}

			siteURL := site.URL + tc.siteSuffix
			var other *httptest.Server
			var otherCount *atomic.Int64
			if tc.newSite {
				other, otherCount = countingJiraSite(t, http.StatusOK)
				siteURL = other.URL
			}
			email := tc.email
			if email == "" {
				email = "me@example.com"
			}

			rec := patchInstance(t, srv, seeded.ID, instanceBody(t, tc.bodyName, siteURL, email, tc.token, tc.hue))

			if rec.Code != tc.status {
				t.Fatalf("status = %d, want %d; body %s", rec.Code, tc.status, rec.Body)
			}
			switch got := count.Load(); {
			case tc.requests == noRequests && got != 0:
				t.Errorf("the site saw %d requests, want none", got)
			case tc.requests == someRequest && got == 0:
				t.Error("the site saw no request; this save must check the credentials")
			}

			stored, err := db.Instance(context.Background(), seeded.ID)
			if err != nil {
				t.Fatalf("Instance() returned error: %v", err)
			}
			if got := hueText(stored.ColourHue); got != hueText(tc.wantHue) {
				t.Errorf("stored hue = %s, want %s", got, hueText(tc.wantHue))
			}
			if stored.Name != tc.wantName {
				t.Errorf("stored name = %q, want %q", stored.Name, tc.wantName)
			}
			if tc.colourOnly && stored.APIBaseURL != seeded.APIBaseURL {
				t.Errorf("stored apiBaseUrl = %q, want the seeded %q", stored.APIBaseURL, seeded.APIBaseURL)
			}
			if tc.newSite {
				if stored.SiteURL != other.URL {
					t.Errorf("stored siteUrl = %q, want the new site %q", stored.SiteURL, other.URL)
				}
				if otherCount.Load() == 0 {
					t.Error("the new site saw no request; a new site must be resolved and checked")
				}
			}
		})
	}
}

// The store keeps a hue a write leaves out; this proves a rename through the
// API reaches that guard rather than writing the hue some other way.
func TestPatchWithoutAHueKeepsTheStoredHue(t *testing.T) {
	srv, db, sealer := newServerWithStore(t)
	site := jiraSiteServer(t, http.StatusOK)
	pointAtSite(srv, site)
	inst := seedInstanceAtSite(t, db, sealer, site)
	setStoredHue(t, db, inst, 40)

	rec := patchInstance(t, srv, inst.ID, instanceBody(t, "Renamed", site.URL, "me@example.com", "", ""))

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d; body %s", rec.Code, http.StatusOK, rec.Body)
	}
	// Its own shape, so the test reads what is on the wire rather than through instanceDTO.
	var patched struct {
		ColourHue *int `json:"colourHue"`
	}
	if err := json.NewDecoder(rec.Body).Decode(&patched); err != nil {
		t.Fatalf("decoding body: %v", err)
	}
	if got := hueText(patched.ColourHue); got != "40" {
		t.Errorf("response colourHue = %s, want 40", got)
	}
	if got := hueText(storedHue(t, db, inst.ID)); got != "40" {
		t.Errorf("stored hue = %s, want 40", got)
	}
}

func TestPatchThenGetKeepsTheHue(t *testing.T) {
	srv, db, sealer := newServerWithStore(t)
	site := jiraSiteServer(t, http.StatusOK)
	pointAtSite(srv, site)
	first := seedInstanceAtSite(t, db, sealer, site)
	second := seedInstanceAtSite(t, db, sealer, site)

	if rec := patchInstance(t, srv, second.ID,
		instanceBody(t, "Work", site.URL, "me@example.com", "", "0")); rec.Code != http.StatusOK {
		t.Fatalf("PATCH status = %d, want %d; body %s", rec.Code, http.StatusOK, rec.Body)
	}

	req := httptest.NewRequest(http.MethodGet, "/api/instances", nil)
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET status = %d, want %d", rec.Code, http.StatusOK)
	}

	// Its own shape, so the test reads what is on the wire rather than through instanceDTO.
	var list struct {
		Instances []struct {
			ID        int64 `json:"id"`
			ColourHue *int  `json:"colourHue"`
		} `json:"instances"`
	}
	if err := json.NewDecoder(rec.Body).Decode(&list); err != nil {
		t.Fatalf("decoding body: %v", err)
	}
	hues := map[int64]string{}
	for _, inst := range list.Instances {
		hues[inst.ID] = hueText(inst.ColourHue)
	}
	if hues[first.ID] != "<nil>" {
		t.Errorf("first colourHue = %s, want <nil>", hues[first.ID])
	}
	if hues[second.ID] != "0" {
		t.Errorf("second colourHue = %s, want 0", hues[second.ID])
	}
}
