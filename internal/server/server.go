// Package server wires the HTTP routes for the dashboard.
package server

import (
	"errors"
	"io/fs"
	"net/http"
	"path"
	"strings"
	"sync"
	"time"

	"github.com/dgerrese/ThatApp/internal/config"
	"github.com/dgerrese/ThatApp/internal/crypto"
	"github.com/dgerrese/ThatApp/internal/store"
	"github.com/dgerrese/ThatApp/internal/update"
)

// Server routes API requests and serves the PWA's static assets.
type Server struct {
	cfg     *config.Config
	assets  fs.FS
	db      *store.Store
	sealer  *crypto.Sealer
	clients *instanceClients
	mux     *http.ServeMux
	// Updates is nil when no update check runs (a dev build).
	Updates interface{ Status() update.Status }
	// now reads the wall clock. Tests replace it to place a request at a
	// chosen instant, which is the only way to prove which local day an entry
	// lands on when cfg.Location is hours away from the machine's clock.
	now func() time.Time
	// pushMu serialises handlePushDay and handleFetchWeek: without it, two
	// concurrent pushes can both read the same entry as unpushed before either
	// writes worklog_id, creating a duplicate worklog in real Jira — and a push
	// racing a fetch could do the same across the two handlers, one creating a
	// worklog for an entry the other is simultaneously creating a local entry
	// for. Both are once-a-day operations, so serialising them costs nothing —
	// the alternative is a duplicate a user can only undo by hand in Jira's
	// own UI.
	pushMu sync.Mutex
}

type apiRoute struct {
	pattern string
	handle  func(*Server, http.ResponseWriter, *http.Request)
}

var apiRoutes = []apiRoute{
	{"GET /api/health", (*Server).handleHealth},
	{"GET /api/version", (*Server).handleVersion},
	{"GET /api/instances", (*Server).handleListInstances},
	{"POST /api/instances", (*Server).handleCreateInstance},
	{"PATCH /api/instances/{id}", (*Server).handleUpdateInstance},
	{"DELETE /api/instances/{id}", (*Server).handleDeleteInstance},
	{"POST /api/instances/{id}/test", (*Server).handleTestInstance},
	{"GET /api/issues", (*Server).handleListIssues},
	{"GET /api/issues/search", (*Server).handleSearchIssues},
	{"GET /api/pins", (*Server).handleListPins},
	{"POST /api/pins", (*Server).handleCreatePin},
	{"DELETE /api/pins/{id}", (*Server).handleDeletePin},
	{"GET /api/entries", (*Server).handleListEntries},
	{"POST /api/entries", (*Server).handleCreateEntry},
	{"PATCH /api/entries/{id}", (*Server).handleUpdateEntry},
	{"DELETE /api/entries/{id}", (*Server).handleDeleteEntry},
	{"POST /api/entries/{id}/restore", (*Server).handleRestoreEntry},
	{"GET /api/timer", (*Server).handleGetTimer},
	{"POST /api/timer/start", (*Server).handleStartTimer},
	{"POST /api/timer/stop", (*Server).handleStopTimer},
	{"POST /api/push", (*Server).handlePushDay},
	{"GET /api/week", (*Server).handleWeek},
	{"POST /api/week/fetch", (*Server).handleFetchWeek},
}

// New builds a Server that serves its static files from assets. Production
// passes an embedded filesystem; development passes one backed by web/dist.
func New(cfg *config.Config, assets fs.FS, db *store.Store, sealer *crypto.Sealer) *Server {
	s := &Server{
		cfg:    cfg,
		assets: assets,
		db:     db,
		sealer: sealer,
		mux:    http.NewServeMux(),
		now:    time.Now,
	}
	s.clients = newInstanceClients(db, sealer)

	for _, rt := range apiRoutes {
		s.mux.HandleFunc(rt.pattern, func(w http.ResponseWriter, r *http.Request) { rt.handle(s, w, r) })
	}
	s.mux.HandleFunc("/api/", handleAPINotFound)
	// Every method, not "POST /mcp": the catch-all "/" below would otherwise
	// take a GET and serve the app shell where the transport asks for a 405.
	s.mux.HandleFunc("/mcp", s.handleMCP)
	s.mux.HandleFunc("/", s.handleAsset)

	return s
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.mux.ServeHTTP(w, r)
}

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func handleAPINotFound(w http.ResponseWriter, _ *http.Request) {
	writeError(w, http.StatusNotFound, "not_found", "no such endpoint")
}

// handleAsset serves a file from the asset filesystem, falling back to the app
// shell so that client-side routes such as /week survive a page refresh.
func (s *Server) handleAsset(w http.ResponseWriter, r *http.Request) {
	name := path.Clean(strings.TrimPrefix(r.URL.Path, "/"))
	if name == "" || name == "." {
		name = "index.html"
	}

	if _, err := fs.Stat(s.assets, name); err != nil {
		if !errors.Is(err, fs.ErrNotExist) {
			http.Error(w, "asset lookup failed", http.StatusInternalServerError)
			return
		}
		name = "index.html"
	}

	// ServeFileFS types manifest.json as application/json from its extension;
	// it is a web app manifest, and browsers key on the more specific type.
	if name == "manifest.json" {
		w.Header().Set("Content-Type", "application/manifest+json")
	}
	http.ServeFileFS(w, r, s.assets, name)
}
