package server

import (
	"encoding/json"
	"os"
	"slices"
	"strings"
	"testing"
)

// mcpPath is the one spec path with no apiRoutes row: it is registered by hand
// because it answers every method.
const mcpPath = "/mcp"

var httpMethods = []string{"GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"}

type specFile struct {
	Paths      map[string]map[string]json.RawMessage `json:"paths"`
	Components struct {
		Schemas struct {
			ErrorCode struct {
				Enum   []string `json:"enum"`
				XCodes map[string]struct {
					Embedded bool `json:"embedded"`
				} `json:"x-codes"`
			} `json:"ErrorCode"`
		} `json:"schemas"`
	} `json:"components"`
}

func loadSpec(t *testing.T) specFile {
	t.Helper()
	raw, err := os.ReadFile("../../docs/openapi.json")
	if err != nil {
		t.Fatalf("reading the spec: %v", err)
	}
	var spec specFile
	if err := json.Unmarshal(raw, &spec); err != nil {
		t.Fatalf("parsing the spec: %v", err)
	}
	return spec
}

func specRoutes(spec specFile) map[string]bool {
	routes := map[string]bool{}
	for path, item := range spec.Paths {
		if path == mcpPath {
			continue
		}
		for key := range item {
			if method := strings.ToUpper(key); slices.Contains(httpMethods, method) {
				routes[method+" "+path] = true
			}
		}
	}
	return routes
}

func TestOpenAPIDescribesEveryRoute(t *testing.T) {
	routes := specRoutes(loadSpec(t))
	for _, rt := range apiRoutes {
		t.Run(rt.pattern, func(t *testing.T) {
			if !routes[rt.pattern] {
				t.Errorf("%q is registered but docs/openapi.json does not describe it", rt.pattern)
			}
		})
	}
}

func TestOpenAPIDescribesNoUnregisteredRoute(t *testing.T) {
	registered := map[string]bool{}
	for _, rt := range apiRoutes {
		registered[rt.pattern] = true
	}
	for route := range specRoutes(loadSpec(t)) {
		t.Run(route, func(t *testing.T) {
			if !registered[route] {
				t.Errorf("docs/openapi.json describes %q but no such route is registered", route)
			}
		})
	}
}

func TestOpenAPINamesEveryInstanceErrorCode(t *testing.T) {
	xcodes := loadSpec(t).Components.Schemas.ErrorCode.XCodes
	codes := []string{"unexpected"}
	for _, c := range instanceErrors {
		codes = append(codes, c.code)
	}
	for _, code := range codes {
		t.Run(code, func(t *testing.T) {
			entry, ok := xcodes[code]
			if !ok {
				t.Fatalf("instance error code %q is missing from ErrorCode x-codes", code)
			}
			if !entry.Embedded {
				t.Errorf("instance error code %q must be marked embedded: it appears in 200 bodies", code)
			}
		})
	}
}

func TestOpenAPIErrorCodeMetadataMatchesEnum(t *testing.T) {
	schema := loadSpec(t).Components.Schemas.ErrorCode
	for _, code := range schema.Enum {
		if _, ok := schema.XCodes[code]; !ok {
			t.Errorf("code %q is in the ErrorCode enum but has no x-codes entry", code)
		}
	}
	for code := range schema.XCodes {
		if !slices.Contains(schema.Enum, code) {
			t.Errorf("code %q has an x-codes entry but is not in the ErrorCode enum", code)
		}
	}
}

func TestOpenAPIDescribesMCPPost(t *testing.T) {
	if _, ok := loadSpec(t).Paths[mcpPath]["post"]; !ok {
		t.Errorf("docs/openapi.json does not describe a post operation on %s", mcpPath)
	}
}
