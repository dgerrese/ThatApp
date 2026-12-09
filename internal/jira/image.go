package jira

import (
	"context"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"path"
	"slices"
	"strings"
)

// Image's guards; each is a refusal, not a transport fault.
var (
	ErrNotImage        = errors.New("jira: not an allowed image type")
	ErrImageTooLarge   = errors.New("jira: image too large")
	ErrRedirectOffHost = errors.New("jira: redirect to another host")
	ErrImageTarget     = errors.New("jira: image target not allowed")
)

// SVG is absent on purpose: served from the app's origin it could carry script.
var imageTypes = []string{"image/png", "image/jpeg", "image/gif", "image/webp"}

func origin(u *url.URL) string { return u.Scheme + "://" + u.Host }

// onBase reports whether u sits under base's origin and path. The path is
// cleaned first, so a ".." (or an encoded one, which url.Parse has decoded)
// cannot climb out of the instance's gateway prefix into another tenant's.
func onBase(u, base *url.URL) bool {
	return origin(u) == origin(base) && strings.HasPrefix(path.Clean("/"+u.Path), strings.TrimSuffix(base.Path, "/")+"/")
}

// Image GETs target and returns its body. Basic auth is set only when target's
// origin equals the client's base origin. No redirect is followed, even on the
// same host: on the shared gateway one would cross tenants with the credentials.
func (c *Client) Image(ctx context.Context, target string, maxBytes int64) (contentType string, body []byte, err error) {
	targetURL, err := url.Parse(target)
	if err != nil {
		return "", nil, fmt.Errorf("parsing image URL %q: %w", target, err)
	}
	baseURL, err := url.Parse(c.baseURL)
	if err != nil {
		return "", nil, fmt.Errorf("parsing base URL %q: %w", c.baseURL, err)
	}

	if targetURL.Scheme != "http" && targetURL.Scheme != "https" {
		return "", nil, fmt.Errorf("image URL %q needs an http or https scheme: %w", target, ErrImageTarget)
	}
	// On the base origin only the instance's own prefix is fetched, with
	// credentials; another path there is another tenant's on a shared gateway.
	sameOrigin := origin(targetURL) == origin(baseURL)
	if sameOrigin && !onBase(targetURL, baseURL) {
		return "", nil, fmt.Errorf("image URL path %q is outside %q: %w", targetURL.Path, baseURL.Path, ErrImageTarget)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return "", nil, fmt.Errorf("building image request: %w", err)
	}
	if sameOrigin {
		req.SetBasicAuth(c.email, c.token)
	}

	noRedirects := *c.http
	noRedirects.CheckRedirect = func(*http.Request, []*http.Request) error { return ErrRedirectOffHost }

	resp, err := noRedirects.Do(req)
	if err != nil {
		if errors.Is(err, ErrRedirectOffHost) {
			return "", nil, fmt.Errorf("GET %s: %w", targetURL.Path, ErrRedirectOffHost)
		}
		return "", nil, fmt.Errorf("GET %s: %w: %w", targetURL.Path, ErrUnreachable, err)
	}
	defer func() { _ = resp.Body.Close() }()

	if err := statusError(http.MethodGet, targetURL.Path, resp); err != nil {
		return "", nil, err
	}

	mediaType, _, err := mime.ParseMediaType(resp.Header.Get("Content-Type"))
	if err != nil || !slices.Contains(imageTypes, mediaType) {
		return "", nil, fmt.Errorf("GET %s answered %q: %w", targetURL.Path, resp.Header.Get("Content-Type"), ErrNotImage)
	}

	body, err = io.ReadAll(io.LimitReader(resp.Body, maxBytes+1))
	if err != nil {
		return "", nil, fmt.Errorf("reading image from %s: %w: %w", targetURL.Path, ErrUnreachable, err)
	}
	if int64(len(body)) > maxBytes {
		return "", nil, fmt.Errorf("GET %s over %d bytes: %w", targetURL.Path, maxBytes, ErrImageTooLarge)
	}

	return mediaType, body, nil
}
