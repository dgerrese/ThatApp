package server

import (
	"context"
	"database/sql"
	"errors"
	"log"
	"net/http"
	"net/url"
	"path"
	"regexp"
	"strings"

	"github.com/dgerrese/ThatApp/internal/jira"
	"github.com/dgerrese/ThatApp/internal/store"
)

var errImageNotAllowed = errors.New("image not on this instance")

// A var only so the test can lower it.
var imageMaxBytes int64 = 10 << 20

// attachmentPath matches an attachment path, relative to the site root or to
// the gateway prefix. secure/attachment is the content download.
var attachmentPath = regexp.MustCompile(
	`^/(?:secure/(attachment|thumbnail)/(\d+)(?:/.*)?|rest/api/[23]/attachment/(content|thumbnail)/(\d+))$`)

func sameOrigin(a, b *url.URL) bool {
	return strings.EqualFold(a.Scheme, b.Scheme) && strings.EqualFold(a.Host, b.Host)
}

// attachmentOnGateway re-bases an attachment path to the API base with
// redirect=false, since Jira otherwise answers 303 to another host. ok is
// false when rest is not an attachment path.
func attachmentOnGateway(base *url.URL, rest string) (string, bool) {
	m := attachmentPath.FindStringSubmatch(rest)
	if m == nil {
		return "", false
	}

	kind, id := m[3], m[4]
	if kind == "" {
		kind, id = m[1], m[2]
		if kind == "attachment" {
			kind = "content"
		}
	}
	out := *base
	out.Path = strings.TrimSuffix(base.Path, "/") + "/rest/api/3/attachment/" + kind + "/" + id
	out.RawQuery = "redirect=false"

	return out.String(), true
}

// imageTarget decides what, if anything, the proxy may fetch for src. Only the
// instance's own site (fetched without credentials) and its own API base
// prefix (with them) qualify. Every check reads the parsed URL, never src.
func imageTarget(inst store.Instance, src string) (string, error) {
	refuse := func() (string, error) { return "", errImageNotAllowed }

	u, err := url.Parse(src)
	if err != nil {
		return refuse()
	}
	site, siteErr := url.Parse(inst.SiteURL)
	base, baseErr := url.Parse(inst.APIBaseURL)
	if baseErr != nil {
		return refuse()
	}

	if !u.IsAbs() {
		if inst.SiteURL == "" || siteErr != nil {
			return refuse()
		}
		u = site.ResolveReference(u)
	}
	if (u.Scheme != "http" && u.Scheme != "https") || u.User != nil || u.Host == "" {
		return refuse()
	}
	if p := strings.TrimSuffix(u.Path, "/"); path.Clean(p) != p {
		return refuse()
	}

	if inst.SiteURL != "" && siteErr == nil && sameOrigin(u, site) {
		if target, ok := attachmentOnGateway(base, u.Path); ok {
			return target, nil
		}
		u.Host = strings.ToLower(u.Host)

		return u.String(), nil
	}

	if sameOrigin(u, base) {
		prefix := strings.TrimSuffix(base.Path, "/") + "/"
		if !strings.HasPrefix(u.Path, prefix) {
			return refuse()
		}
		if target, ok := attachmentOnGateway(base, strings.TrimPrefix(u.Path, prefix[:len(prefix)-1])); ok {
			return target, nil
		}
		u.Host = strings.ToLower(u.Host)

		return u.String(), nil
	}

	return refuse()
}

// handleGetImage proxies one description image with the instance's
// credentials, from the instance's own site or gateway prefix only. A path on
// the gateway that is not an attachment is fetched with credentials as is; what
// comes back is bounded by the image-type allowlist in Client.Image, not by the path.
func (s *Server) handleGetImage(w http.ResponseWriter, r *http.Request) {
	id, ok := idFromPath(w, r, "no such instance")
	if !ok {
		return
	}

	inst, err := s.db.Instance(r.Context(), id)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "instance_not_found", "no such instance")
			return
		}
		writeError(w, http.StatusInternalServerError, "store_failed", "could not read the instance")

		return
	}

	src := r.URL.Query().Get("src")
	if src == "" {
		writeError(w, http.StatusBadRequest, "invalid_request", "a src is required")
		return
	}

	target, err := imageTarget(*inst, src)
	if err != nil {
		log.Printf("image proxy: instance %d refused src %q: %v", id, src, err)
		writeError(w, http.StatusBadRequest, "image_not_allowed", "that image is not on this instance")
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), issueFetchTimeout)
	defer cancel()

	client, err := s.clients.forInstance(ctx, inst)
	if err != nil {
		writeInstanceError(w, err)
		return
	}

	contentType, body, err := client.Image(ctx, target, imageMaxBytes)
	switch {
	case errors.Is(err, jira.ErrImageTarget):
		log.Printf("image proxy: instance %d refused src %q: %v", id, src, err)
		writeError(w, http.StatusBadRequest, "image_not_allowed", "that image is not on this instance")
		return
	case errors.Is(err, jira.ErrRedirectOffHost), errors.Is(err, jira.ErrNotImage), errors.Is(err, jira.ErrImageTooLarge):
		log.Printf("image proxy: instance %d refused src %q: %v", id, src, err)
		writeError(w, http.StatusBadGateway, "image_refused", "the image could not be served")
		return
	case errors.Is(err, jira.ErrNotFound):
		writeError(w, http.StatusNotFound, "image_not_found", "no such image on this instance")
		return
	case err != nil:
		writeInstanceError(w, err)
		return
	}

	h := w.Header()
	h.Set("Content-Type", contentType)
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Security-Policy", "default-src 'none'")
	h.Set("Cache-Control", "no-store")
	_, _ = w.Write(body)
}
