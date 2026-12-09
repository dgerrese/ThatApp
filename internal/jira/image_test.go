package jira_test

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	"github.com/dgerrese/ThatApp/internal/jira"
)

func TestImage(t *testing.T) {
	var bSeen, c2Seen atomic.Int32
	b := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/img" {
			bSeen.Add(1)
		}
		if r.Header.Get("Authorization") != "" {
			t.Errorf("B received credentials")
		}
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write([]byte("PNG"))
	}))
	t.Cleanup(b.Close)

	var mode string
	a := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/ex/jira/c1/rb":
			http.Redirect(w, r, b.URL+"/img", http.StatusFound)
			return
		case "/ex/jira/c1/r":
			http.Redirect(w, r, "/ex/jira/c2/img", http.StatusFound)
			return
		case "/ex/jira/c2/img":
			c2Seen.Add(1)
		}
		if mode == "status404" {
			http.NotFound(w, r)
			return
		}
		if user, pass, ok := r.BasicAuth(); !ok || user != "dion@example.com" || pass != "secret-token" {
			t.Errorf("A request without the client's credentials: %v", r.Header)
		}
		switch mode {
		case "html":
			w.Header().Set("Content-Type", "text/html")
		case "svg":
			w.Header().Set("Content-Type", "image/svg+xml")
		default:
			w.Header().Set("Content-Type", "image/png; charset=binary")
		}
		body := map[string]string{"large": "12345678901", "cap": "1234567890"}[mode]
		if body == "" {
			body = "PNG"
		}
		_, _ = w.Write([]byte(body))
	}))
	t.Cleanup(a.Close)

	client, err := jira.New(a.URL+"/ex/jira/c1", "dion@example.com", "secret-token")
	if err != nil {
		t.Fatal(err)
	}

	tests := []struct {
		name    string
		target  string
		mode    string
		wantErr error
		want    string
	}{
		{"png from the base, with auth", a.URL + "/ex/jira/c1/rest/api/3/attachment/content/1?redirect=false", "", nil, "PNG"},
		{"png from another origin, no auth", b.URL + "/images/icons/emoticons/smile.png", "", nil, "PNG"},
		{"in scope, bare prefix child", a.URL + "/ex/jira/c1/x", "", nil, "PNG"},
		{"another tenant on the same origin", a.URL + "/ex/jira/c2/img", "", jira.ErrImageTarget, ""},
		{"a prefix lookalike", a.URL + "/ex/jira/c10/img", "", jira.ErrImageTarget, ""},
		{"dot-dot escape", a.URL + "/ex/jira/c1/../c2/img", "", jira.ErrImageTarget, ""},
		{"encoded dot-dot escape", a.URL + "/ex/jira/c1/%2e%2e/c2/img", "", jira.ErrImageTarget, ""},
		{"a scheme that is not http", "file:///etc/passwd", "", jira.ErrImageTarget, ""},
		{"redirect to another host", a.URL + "/ex/jira/c1/rb", "", jira.ErrRedirectOffHost, ""},
		{"redirect on the same host", a.URL + "/ex/jira/c1/r", "", jira.ErrRedirectOffHost, ""},
		{"html", a.URL + "/ex/jira/c1/x", "html", jira.ErrNotImage, ""},
		{"svg", a.URL + "/ex/jira/c1/x", "svg", jira.ErrNotImage, ""},
		{"too large", a.URL + "/ex/jira/c1/x", "large", jira.ErrImageTooLarge, ""},
		{"exactly the cap", a.URL + "/ex/jira/c1/x", "cap", nil, "1234567890"},
		{"not found", a.URL + "/ex/jira/c1/x", "status404", jira.ErrNotFound, ""},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			mode = tc.mode
			ct, body, err := client.Image(context.Background(), tc.target, 10)
			if tc.wantErr != nil {
				if !errors.Is(err, tc.wantErr) {
					t.Fatalf("err = %v, want %v", err, tc.wantErr)
				}
				return
			}
			if err != nil {
				t.Fatalf("Image: %v", err)
			}
			if ct != "image/png" {
				t.Errorf("content type = %q", ct)
			}
			if string(body) != tc.want {
				t.Errorf("body = %q, want %q", body, tc.want)
			}
		})
	}

	if n := bSeen.Load(); n != 0 {
		t.Errorf("the other host's /img saw %d requests, want 0", n)
	}
	if n := c2Seen.Load(); n != 0 {
		t.Errorf("the other tenant's /ex/jira/c2/img saw %d requests, want 0", n)
	}
}
