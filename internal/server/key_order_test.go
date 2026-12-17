package server

import (
	"cmp"
	"slices"
	"testing"
)

// The same table is in web/src/instance-order.test.ts; the two must stay identical.
func TestCompareIssueKeys(t *testing.T) {
	cases := []struct {
		a, b string
		sign int
		why  string
	}{
		{"ABC-9", "ABC-10", -1, "the number by value"},
		{"ABC-10", "ABC-9", 1, "the mirror"},
		{"ABC-2", "ABD-1", -1, "the project first"},
		{"AB-10", "ABC-1", -1, "AB before ABC"},
		{"X-1", "ABC-2", 1, "two projects"},
		{"ABC-1", "ABC-1", 0, "equal"},
		{"ABC-01", "ABC-1", -1, "a numeric tie falls back to the whole key"},
		{"AB_C-1", "ABC-1", 1, "_ (0x5F) after C (0x43); localeCompare would say -1"},
		{"ABC", "ABC-1", 1, "no numeric tail sorts after a key with one"},
		{"A-5x", "A-10", 1, "the same; a byte compare happens to agree here"},
		{"A-5x", "A-9", 1, "the same, where a byte compare would say -1 (the cycle A-9 < A-10 < A-5x < A-9)"},
		{"A-5x", "ABC", -1, "two keys with no numeric tail compare by byte"},
		{"A-+5", "A-10", 1, "a signed tail is not digits-only; Atoi alone would accept it"},
	}
	for _, tc := range cases {
		t.Run(tc.a+"/"+tc.b, func(t *testing.T) {
			if got := cmp.Compare(compareIssueKeys(tc.a, tc.b), 0); got != tc.sign {
				t.Errorf("compareIssueKeys(%q, %q) sign = %d, want %d (%s)", tc.a, tc.b, got, tc.sign, tc.why)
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
