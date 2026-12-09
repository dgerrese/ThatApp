package server

import (
	"bytes"
	"errors"
	"log"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/dgerrese/ThatApp/internal/store"
)

func TestImageTarget(t *testing.T) {
	const (
		site = "https://ridge.atlassian.net"
		gw   = "https://api.atlassian.com/ex/jira/c1"
	)
	denied := ""

	tests := []struct {
		name, site, src, want string
	}{
		{"relative attachment", site, "/secure/attachment/10001/shot.png", gw + "/rest/api/3/attachment/content/10001?redirect=false"},
		{"absolute site attachment", site, site + "/secure/attachment/10001/shot.png", gw + "/rest/api/3/attachment/content/10001?redirect=false"},
		{"site REST content", site, site + "/rest/api/2/attachment/content/7", gw + "/rest/api/3/attachment/content/7?redirect=false"},
		{"site thumbnail", site, "/secure/thumbnail/7/x.png", gw + "/rest/api/3/attachment/thumbnail/7?redirect=false"},
		{"emoticon", site, "/images/icons/emoticons/smile.png", site + "/images/icons/emoticons/smile.png"},
		{"own gateway prefix", site, gw + "/rest/api/3/attachment/content/7", gw + "/rest/api/3/attachment/content/7?redirect=false"},
		{"other cloud id", site, "https://api.atlassian.com/ex/jira/c2/rest/api/3/attachment/content/7", denied},
		{"prefix lookalike", site, "https://api.atlassian.com/ex/jira/c10/rest/api/3/attachment/content/7", denied},
		{"dot-dot escape", site, gw + "/../c2/rest/api/3/attachment/content/7", denied},
		{"encoded dot-dot escape", site, gw + "/%2e%2e/c2/rest/api/3/attachment/content/7", denied},
		{"upper-case gateway host", site, "https://API.ATLASSIAN.COM/ex/jira/c1/rest/api/3/attachment/content/7", gw + "/rest/api/3/attachment/content/7?redirect=false"},
		{"upper-case site host", site, "https://RIDGE.ATLASSIAN.NET/secure/attachment/1/a.png", gw + "/rest/api/3/attachment/content/1?redirect=false"},
		{"other host", site, "https://evil.example/x.png", denied},
		{"scheme-relative other host", site, "//evil.example/x.png", denied},
		{"userinfo", site, "https://ridge.atlassian.net@evil.example/x.png", denied},
		{"userinfo on own host", site, "https://u:p@ridge.atlassian.net/x.png", denied},
		{"data URL", site, "data:image/png;base64,AAAA", denied},
		{"relative, no site URL", "", "/secure/attachment/1/a.png", denied},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := imageTarget(store.Instance{SiteURL: tc.site, APIBaseURL: gw}, tc.src)

			if tc.want == denied {
				if !errors.Is(err, errImageNotAllowed) {
					t.Fatalf("got %q, %v; want errImageNotAllowed", got, err)
				}
				return
			}
			if err != nil || got != tc.want {
				t.Errorf("got %q, %v; want %q", got, err, tc.want)
			}
		})
	}
}

func TestGetImage(t *testing.T) {
	type seen struct {
		path, query, auth string
		n                 int
	}
	var gwSeen, siteSeen seen
	record := func(s *seen, r *http.Request) {
		*s = seen{r.URL.Path, r.URL.RawQuery, r.Header.Get("Authorization"), s.n + 1}
	}

	var siteURL string
	// gwMode steers the gateway stand-in for one row.
	var gwStatus int
	var gwType, gwBody, gwLocation string
	gateway := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		record(&gwSeen, r)
		if gwLocation != "" {
			http.Redirect(w, r, gwLocation, http.StatusFound)
			return
		}
		w.Header().Set("Content-Type", gwType)
		w.WriteHeader(gwStatus)
		_, _ = w.Write([]byte(gwBody))
	}))
	t.Cleanup(gateway.Close)
	site := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		record(&siteSeen, r)
		w.Header().Set("Content-Type", "image/gif")
		_, _ = w.Write([]byte("GIF"))
	}))
	t.Cleanup(site.Close)
	siteURL = site.URL

	const attachment = "/secure/attachment/10001/shot.png"
	tests := []struct {
		name, src                string
		gwStatus                 int
		gwType, gwBody, location string
		maxBytes                 int64
		noSrc                    bool
		wantStatus               int
		wantCode, wantType       string
		wantBody                 string
		wantGW, wantSite         int
		wantAuth                 bool
	}{
		{
			name: "gateway attachment", src: attachment, gwStatus: 200, gwType: "image/png", gwBody: "PNG",
			wantStatus: 200, wantType: "image/png", wantBody: "PNG", wantGW: 1, wantAuth: true,
		},
		{
			name: "site emoticon", src: "/images/icons/smile.gif", wantStatus: 200, wantType: "image/gif",
			wantBody: "GIF", wantSite: 1,
		},
		{name: "other host", src: "https://evil.example/x.png", wantStatus: 400, wantCode: "image_not_allowed"},
		{
			name: "gateway redirects off its host", src: attachment, location: siteURL + "/elsewhere.png",
			wantStatus: 502, wantCode: "image_refused", wantGW: 1,
		},
		{
			name: "html", src: attachment, gwStatus: 200, gwType: "text/html", gwBody: "<p>",
			wantStatus: 502, wantCode: "image_refused", wantGW: 1,
		},
		{
			name: "over the cap", src: attachment, gwStatus: 200, gwType: "image/png", gwBody: "0123456789A",
			maxBytes: 10, wantStatus: 502, wantCode: "image_refused", wantGW: 1,
		},
		{
			name: "gateway 404", src: attachment, gwStatus: 404, gwType: "text/plain",
			wantStatus: 404, wantCode: "image_not_found", wantGW: 1,
		},
		{name: "no src", noSrc: true, wantStatus: 400, wantCode: "invalid_request"},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			srv, db, sealer := newServerWithStore(t)
			seedInstance(t, db, sealer, "Ridgeline", site.URL, gateway.URL+"/ex/jira/c1")
			gwSeen, siteSeen = seen{}, seen{}
			gwStatus, gwType, gwBody, gwLocation = tc.gwStatus, tc.gwType, tc.gwBody, tc.location
			if tc.maxBytes > 0 {
				old := imageMaxBytes
				imageMaxBytes = tc.maxBytes
				t.Cleanup(func() { imageMaxBytes = old })
			}

			target := "/api/instances/1/image"
			if !tc.noSrc {
				target += "?src=" + url.QueryEscape(tc.src)
			}
			var logged bytes.Buffer
			previous := log.Writer()
			log.SetOutput(&logged)
			t.Cleanup(func() { log.SetOutput(previous) })

			rec := httptest.NewRecorder()
			srv.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, target, nil))

			refused := tc.wantCode == "image_not_allowed" || tc.wantCode == "image_refused"
			if logged.String() != "" != refused || (refused && !strings.Contains(logged.String(), tc.src)) {
				t.Errorf("refusal=%v but log = %q; a refusal must log the src %q", refused, logged.String(), tc.src)
			}
			if rec.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d; body %s", rec.Code, tc.wantStatus, rec.Body)
			}
			if tc.wantCode != "" && !strings.Contains(rec.Body.String(), `"`+tc.wantCode+`"`) {
				t.Errorf("body = %s, want code %s", rec.Body, tc.wantCode)
			}
			if gwSeen.n != tc.wantGW || siteSeen.n != tc.wantSite {
				t.Errorf("gateway saw %d, site saw %d; want %d, %d", gwSeen.n, siteSeen.n, tc.wantGW, tc.wantSite)
			}
			if tc.wantStatus != 200 {
				return
			}
			if rec.Body.String() != tc.wantBody || rec.Header().Get("Content-Type") != tc.wantType {
				t.Errorf("got %q as %q, want %q as %q", rec.Body, rec.Header().Get("Content-Type"), tc.wantBody, tc.wantType)
			}
			for h, want := range map[string]string{
				"X-Content-Type-Options":  "nosniff",
				"Content-Security-Policy": "default-src 'none'",
				"Cache-Control":           "no-store",
			} {
				if got := rec.Header().Get(h); got != want {
					t.Errorf("%s = %q, want %q", h, got, want)
				}
			}
			if tc.wantGW == 1 && (gwSeen.path != "/ex/jira/c1/rest/api/3/attachment/content/10001" ||
				gwSeen.query != "redirect=false" || !strings.HasPrefix(gwSeen.auth, "Basic ")) {
				t.Errorf("gateway saw %+v, want the re-based path, redirect=false and basic auth", gwSeen)
			}
			if tc.wantSite == 1 && siteSeen.auth != "" {
				t.Errorf("site saw Authorization %q, want none", siteSeen.auth)
			}
		})
	}

	t.Run("a refused src answers before the credentials are opened", func(t *testing.T) {
		srv, db, _ := newServerWithStore(t)
		if _, err := db.CreateInstance(t.Context(), store.InstanceInput{
			Name: "Broken", SiteURL: site.URL, APIBaseURL: gateway.URL + "/ex/jira/c1",
			Email: "me@example.com", TokenEnc: []byte("not sealed"),
		}); err != nil {
			t.Fatalf("creating the instance: %v", err)
		}
		rec := httptest.NewRecorder()
		srv.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/instances/1/image?src="+url.QueryEscape("https://evil.example/x.png"), nil))

		if rec.Code != 400 || !strings.Contains(rec.Body.String(), "image_not_allowed") {
			t.Errorf("got %d %s, want 400 image_not_allowed", rec.Code, rec.Body)
		}
	})

	t.Run("unknown instance", func(t *testing.T) {
		srv, _, _ := newServerWithStore(t)
		rec := httptest.NewRecorder()
		srv.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/instances/9/image?src=%2Fx.png", nil))

		if rec.Code != 404 || !strings.Contains(rec.Body.String(), "instance_not_found") {
			t.Errorf("got %d %s, want 404 instance_not_found", rec.Code, rec.Body)
		}
	})
}
