package store

import (
	"context"
	"reflect"
	"slices"
	"testing"
)

func intPtr(n int) *int { return &n }

func TestCacheIssuesUpserts(t *testing.T) {
	cases := []struct {
		name   string
		writes [][]CachedIssue
		want   []CachedIssue
	}{
		{
			name:   "one issue round-trips",
			writes: [][]CachedIssue{{{InstanceID: 1, IssueKey: "AB-1", Summary: "First"}}},
			want:   []CachedIssue{{InstanceID: 1, IssueKey: "AB-1", Summary: "First"}},
		},
		{
			name:   "a rename overwrites",
			writes: [][]CachedIssue{{{InstanceID: 1, IssueKey: "AB-1", Summary: "First"}}, {{InstanceID: 1, IssueKey: "AB-1", Summary: "Renamed"}}},
			want:   []CachedIssue{{InstanceID: 1, IssueKey: "AB-1", Summary: "Renamed"}},
		},
		{
			name:   "the same key in two instances is two rows",
			writes: [][]CachedIssue{{{InstanceID: 1, IssueKey: "AB-1", Summary: "Mine"}, {InstanceID: 2, IssueKey: "AB-1", Summary: "Theirs"}}},
			want:   []CachedIssue{{InstanceID: 1, IssueKey: "AB-1", Summary: "Mine"}, {InstanceID: 2, IssueKey: "AB-1", Summary: "Theirs"}},
		},
		{
			name:   "estimates stored",
			writes: [][]CachedIssue{{{InstanceID: 1, IssueKey: "AB-1", Summary: "First", OriginalEstimateSeconds: intPtr(28800), TimeSpentSeconds: intPtr(3600)}}},
			want:   []CachedIssue{{InstanceID: 1, IssueKey: "AB-1", Summary: "First", OriginalEstimateSeconds: intPtr(28800), TimeSpentSeconds: intPtr(3600)}},
		},
		{
			name: "a re-read without an estimate clears it",
			writes: [][]CachedIssue{
				{{InstanceID: 1, IssueKey: "AB-1", Summary: "First", OriginalEstimateSeconds: intPtr(28800), TimeSpentSeconds: intPtr(3600)}},
				{{InstanceID: 1, IssueKey: "AB-1", Summary: "First", TimeSpentSeconds: intPtr(0)}},
			},
			want: []CachedIssue{{InstanceID: 1, IssueKey: "AB-1", Summary: "First", TimeSpentSeconds: intPtr(0)}},
		},
		{
			name: "a writer that did not read them leaves them",
			writes: [][]CachedIssue{
				{{InstanceID: 1, IssueKey: "AB-1", Summary: "First", OriginalEstimateSeconds: intPtr(28800), TimeSpentSeconds: intPtr(3600)}},
				{{InstanceID: 1, IssueKey: "AB-1", Summary: "Renamed"}},
			},
			want: []CachedIssue{{InstanceID: 1, IssueKey: "AB-1", Summary: "Renamed", OriginalEstimateSeconds: intPtr(28800), TimeSpentSeconds: intPtr(3600)}},
		},
		{
			name:   "a summary-only insert reads as never read",
			writes: [][]CachedIssue{{{InstanceID: 1, IssueKey: "AB-1", Summary: "First"}}},
			want:   []CachedIssue{{InstanceID: 1, IssueKey: "AB-1", Summary: "First"}},
		},
		{
			name:   "an empty write is a no-op",
			writes: [][]CachedIssue{{}},
			want:   []CachedIssue{},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			s := openTestStore(t)
			a := createTestInstanceNamed(t, s, "A")
			b := createTestInstanceNamed(t, s, "B")
			ids := map[int64]int64{1: a.ID, 2: b.ID}
			remap := func(in []CachedIssue) []CachedIssue {
				out := make([]CachedIssue, len(in))
				for i, c := range in {
					c.InstanceID = ids[c.InstanceID]
					out[i] = c
				}

				return out
			}

			for _, w := range tc.writes {
				if err := s.CacheIssues(context.Background(), remap(w)); err != nil {
					t.Fatalf("CacheIssues() returned error: %v", err)
				}
			}
			got, err := s.CachedIssues(context.Background())
			if err != nil {
				t.Fatalf("CachedIssues() returned error: %v", err)
			}
			want := remap(tc.want)
			byKey := func(x, y CachedIssue) int { return int(x.InstanceID - y.InstanceID) }
			slices.SortFunc(got, byKey)
			slices.SortFunc(want, byKey)
			if !slices.EqualFunc(got, want, func(x, y CachedIssue) bool { return reflect.DeepEqual(x, y) }) {
				t.Errorf("CachedIssues() = %v, want %v", got, want)
			}
		})
	}
}

func TestCachedIssuesIsEmptyNotNil(t *testing.T) {
	got, err := openTestStore(t).CachedIssues(context.Background())
	if err != nil {
		t.Fatalf("CachedIssues() returned error: %v", err)
	}
	if got == nil || len(got) != 0 {
		t.Errorf("CachedIssues() = %#v, want empty non-nil", got)
	}
}

func TestAdjustCachedTimeSpent(t *testing.T) {
	cases := []struct {
		name  string
		seed  *CachedIssue
		delta int
		want  []CachedIssue
	}{
		{
			name:  "adds to the cached figure",
			seed:  &CachedIssue{IssueKey: "AB-1", TimeSpentSeconds: intPtr(3600)},
			delta: 900,
			want:  []CachedIssue{{IssueKey: "AB-1", TimeSpentSeconds: intPtr(4500)}},
		},
		{
			name:  "never goes below zero",
			seed:  &CachedIssue{IssueKey: "AB-1", TimeSpentSeconds: intPtr(3600)},
			delta: -5000,
			want:  []CachedIssue{{IssueKey: "AB-1", TimeSpentSeconds: intPtr(0)}},
		},
		{
			name:  "a never-read row stays nil",
			seed:  &CachedIssue{IssueKey: "AB-1"},
			delta: 900,
			want:  []CachedIssue{{IssueKey: "AB-1"}},
		},
		{
			name:  "an uncached key inserts no row",
			delta: 900,
			want:  []CachedIssue{},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			s := openTestStore(t)
			inst := createTestInstanceNamed(t, s, "A")
			want := make([]CachedIssue, len(tc.want))
			for i, c := range tc.want {
				c.InstanceID = inst.ID
				want[i] = c
			}
			if tc.seed != nil {
				seed := *tc.seed
				seed.InstanceID = inst.ID
				if err := s.CacheIssues(t.Context(), []CachedIssue{seed}); err != nil {
					t.Fatalf("CacheIssues() returned error: %v", err)
				}
			}

			if err := s.AdjustCachedTimeSpent(t.Context(), inst.ID, "AB-1", tc.delta); err != nil {
				t.Fatalf("AdjustCachedTimeSpent() returned error: %v", err)
			}

			got, err := s.CachedIssues(t.Context())
			if err != nil {
				t.Fatalf("CachedIssues() returned error: %v", err)
			}
			if !reflect.DeepEqual(got, want) {
				t.Errorf("CachedIssues() = %v, want %v", got, want)
			}
		})
	}
}
