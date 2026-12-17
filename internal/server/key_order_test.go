package server

import (
	"cmp"
	"encoding/json"
	"os"
	"slices"
	"testing"
)

// web/src/instance-order.test.ts reads the same file, so the Go and TS
// comparators cannot drift apart without one of the two tests failing.
const issueKeyOrderCases = "../../web/src/issue-key-order-cases.json"

func TestCompareIssueKeys(t *testing.T) {
	raw, err := os.ReadFile(issueKeyOrderCases)
	if err != nil {
		t.Fatalf("reading the shared case table: %v", err)
	}
	var cases []struct {
		A, B string
		Sign int
		Why  string
	}
	if err := json.Unmarshal(raw, &cases); err != nil {
		t.Fatalf("decoding the shared case table: %v", err)
	}
	if len(cases) == 0 {
		t.Fatal("the shared case table is empty")
	}
	for _, tc := range cases {
		t.Run(tc.A+"/"+tc.B, func(t *testing.T) {
			if got := cmp.Compare(compareIssueKeys(tc.A, tc.B), 0); got != tc.Sign {
				t.Errorf("compareIssueKeys(%q, %q) sign = %d, want %d (%s)", tc.A, tc.B, got, tc.Sign, tc.Why)
			}
		})
	}
}

func TestCompareRowKeys(t *testing.T) {
	positions := map[int64]int{2: 0, 1: 1}
	cases := map[string]struct {
		rows, want []rowKey
	}{
		"position first, then natural key": {
			rows: []rowKey{{1, "A-1"}, {2, "Z-10"}, {2, "Z-9"}},
			want: []rowKey{{2, "Z-9"}, {2, "Z-10"}, {1, "A-1"}},
		},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			got := slices.Clone(tc.rows)
			slices.SortFunc(got, func(a, b rowKey) int { return compareRowKeys(positions, a, b) })
			if !slices.Equal(got, tc.want) {
				t.Errorf("sorted = %v, want %v", got, tc.want)
			}
		})
	}
}
