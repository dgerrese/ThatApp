package store

import (
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"
)

func createTestInstance(t *testing.T, s *Store) *Instance {
	t.Helper()

	inst, err := s.CreateInstance(context.Background(), InstanceInput{
		Name:     "Acme",
		SiteURL:  "https://acme.atlassian.net",
		Email:    "a@b.c",
		TokenEnc: []byte{0x01, 0x02},
	})
	if err != nil {
		t.Fatalf("CreateInstance() returned error: %v", err)
	}

	return inst
}

func createTestInstanceNamed(t *testing.T, s *Store, name string) *Instance {
	t.Helper()

	inst, err := s.CreateInstance(context.Background(), InstanceInput{
		Name:     name,
		SiteURL:  "https://" + strings.ToLower(name) + ".atlassian.net",
		Email:    "a@b.c",
		TokenEnc: []byte{0x01, 0x02},
	})
	if err != nil {
		t.Fatalf("CreateInstance(%q) returned error: %v", name, err)
	}

	return inst
}

func TestCreateInstanceReturnsTheStoredRow(t *testing.T) {
	s := openTestStore(t)

	before := time.Now().UTC().Truncate(time.Second)
	inst := createTestInstance(t, s)
	after := time.Now().UTC()

	if inst.ID == 0 {
		t.Error("ID = 0, want the id the database assigned")
	}
	if inst.Name != "Acme" {
		t.Errorf("Name = %q, want %q", inst.Name, "Acme")
	}
	if inst.CreatedAt.Before(before) || inst.CreatedAt.After(after) {
		t.Errorf("CreatedAt = %v, want within [%v, %v]", inst.CreatedAt, before, after)
	}

	stored, err := s.Instance(context.Background(), inst.ID)
	if err != nil {
		t.Fatalf("Instance() returned error: %v", err)
	}
	if !stored.CreatedAt.Equal(inst.CreatedAt) {
		t.Errorf("stored CreatedAt = %v, want %v — the timestamp did not round-trip", stored.CreatedAt, inst.CreatedAt)
	}
}

func TestInstanceTokenRoundTripsUnchanged(t *testing.T) {
	// The store must treat the token as opaque bytes: encryption is ticket 3's
	// job, and a store that transformed it would break that separation.
	s := openTestStore(t)
	token := []byte{0x00, 0xff, 0x10, 0x00, 0x7f}

	created, err := s.CreateInstance(context.Background(), InstanceInput{
		Name: "Acme", SiteURL: "https://a.example", Email: "a@b.c", TokenEnc: token,
	})
	if err != nil {
		t.Fatalf("CreateInstance() returned error: %v", err)
	}

	stored, err := s.Instance(context.Background(), created.ID)
	if err != nil {
		t.Fatalf("Instance() returned error: %v", err)
	}
	if string(stored.TokenEnc) != string(token) {
		t.Errorf("TokenEnc = %v, want %v", stored.TokenEnc, token)
	}
}

func TestInstancesReturnsEveryRow(t *testing.T) {
	s := openTestStore(t)
	ctx := context.Background()

	for _, name := range []string{"Acme", "Globex"} {
		if _, err := s.CreateInstance(ctx, InstanceInput{
			Name: name, SiteURL: "https://x.example", Email: "a@b.c", TokenEnc: []byte{0x01},
		}); err != nil {
			t.Fatalf("CreateInstance(%q) returned error: %v", name, err)
		}
	}

	all, err := s.Instances(ctx)
	if err != nil {
		t.Fatalf("Instances() returned error: %v", err)
	}
	if len(all) != 2 {
		t.Fatalf("len(Instances()) = %d, want 2", len(all))
	}
}

func instanceIDs(all []Instance) []int64 {
	ids := make([]int64, len(all))
	for i, inst := range all {
		ids[i] = inst.ID
	}

	return ids
}

func instanceIDsNow(t *testing.T, s *Store) []int64 {
	t.Helper()

	all, err := s.Instances(t.Context())
	if err != nil {
		t.Fatalf("Instances() returned error: %v", err)
	}

	return instanceIDs(all)
}

func TestInstancesFollowSortOrderThenID(t *testing.T) {
	s := openTestStore(t)

	// One created_at for all four, so only sort_order and id can decide. The
	// table is scanned in id order, which would hide a dropped id tie-break;
	// this index offers SQLite the ties in reverse id order instead.
	if _, err := s.db.Exec(`CREATE INDEX test_ties_reversed ON instances (sort_order, id DESC)`); err != nil {
		t.Fatalf("creating the index: %v", err)
	}
	for _, row := range []struct{ id, sortOrder int64 }{{9, 0}, {1, 2}, {5, 1}, {7, 1}} {
		if _, err := s.db.Exec(
			`INSERT INTO instances (id, name, site_url, email, api_token_enc, created_at, sort_order)
			 VALUES (?, 'x', 'https://x.example', 'a@b.c', X'01', '2026-08-01T09:00:00Z', ?)`,
			row.id, row.sortOrder,
		); err != nil {
			t.Fatalf("inserting %d: %v", row.id, err)
		}
	}

	if got, want := instanceIDsNow(t, s), []int64{9, 5, 7, 1}; !slices.Equal(got, want) {
		t.Errorf("Instances() ids = %v, want %v", got, want)
	}
}

func TestCreateInstancePlacesLastAndTakesTheNextSlot(t *testing.T) {
	ctx := context.Background()

	t.Run("a reorder and a delete of the top slot", func(t *testing.T) {
		s := openTestStore(t)
		a := createTestInstanceNamed(t, s, "A")
		b := createTestInstanceNamed(t, s, "B")
		c := createTestInstanceNamed(t, s, "C")

		for i, inst := range []*Instance{a, b, c} {
			if inst.ColourSlot != i {
				t.Errorf("%s ColourSlot = %d, want %d", inst.Name, inst.ColourSlot, i)
			}
			stored, err := s.Instance(ctx, inst.ID)
			if err != nil {
				t.Fatalf("Instance(%d) returned error: %v", inst.ID, err)
			}
			if stored.ColourSlot != inst.ColourSlot {
				t.Errorf("%s stored ColourSlot = %d, returned %d", inst.Name, stored.ColourSlot, inst.ColourSlot)
			}
		}
		if got, want := instanceIDsNow(t, s), []int64{a.ID, b.ID, c.ID}; !slices.Equal(got, want) {
			t.Errorf("Instances() ids = %v, want %v", got, want)
		}

		if err := s.SetInstanceOrder(ctx, []int64{c.ID, a.ID, b.ID}); err != nil {
			t.Fatalf("SetInstanceOrder() returned error: %v", err)
		}
		if err := s.DeleteInstance(ctx, c.ID); err != nil {
			t.Fatalf("DeleteInstance() returned error: %v", err)
		}
		d := createTestInstanceNamed(t, s, "D")

		if got, want := instanceIDsNow(t, s), []int64{a.ID, b.ID, d.ID}; !slices.Equal(got, want) {
			t.Errorf("Instances() ids = %v, want %v", got, want)
		}
		if d.ColourSlot != 3 {
			t.Errorf("D ColourSlot = %d, want 3 — deleting C must not free its slot 2", d.ColourSlot)
		}
		next, err := s.NextColourSlot(ctx)
		if err != nil {
			t.Fatalf("NextColourSlot() returned error: %v", err)
		}
		if next != 4 {
			t.Errorf("NextColourSlot() = %d, want 4", next)
		}
	})

	t.Run("deleting the first two still places the new one last", func(t *testing.T) {
		s := openTestStore(t)
		a := createTestInstanceNamed(t, s, "A")
		b := createTestInstanceNamed(t, s, "B")
		c := createTestInstanceNamed(t, s, "C")
		d := createTestInstanceNamed(t, s, "D")
		for _, inst := range []*Instance{a, b} {
			if err := s.DeleteInstance(ctx, inst.ID); err != nil {
				t.Fatalf("DeleteInstance(%d) returned error: %v", inst.ID, err)
			}
		}
		e := createTestInstanceNamed(t, s, "E")

		if got, want := instanceIDsNow(t, s), []int64{c.ID, d.ID, e.ID}; !slices.Equal(got, want) {
			t.Errorf("Instances() ids = %v, want %v", got, want)
		}
	})
}

func TestSetInstanceOrder(t *testing.T) {
	ctx := context.Background()

	// Names stand for the ids A, B and C receive; "?" is an id no instance has.
	cases := map[string]struct {
		order   []string
		wantErr bool
	}{
		"a permutation": {order: []string{"C", "A", "B"}},
		"missing id":    {order: []string{"C", "A"}, wantErr: true},
		"duplicate id":  {order: []string{"C", "A", "A"}, wantErr: true},
		"unknown id":    {order: []string{"C", "A", "?"}, wantErr: true},
		"empty":         {order: []string{}, wantErr: true},
		"nil":           {order: nil, wantErr: true},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			s := openTestStore(t)
			idOf := map[string]int64{"?": 999}
			for _, n := range []string{"A", "B", "C"} {
				idOf[n] = createTestInstanceNamed(t, s, n).ID
			}
			var ids []int64
			if tc.order != nil {
				ids = make([]int64, len(tc.order))
				for i, n := range tc.order {
					ids[i] = idOf[n]
				}
			}

			err := s.SetInstanceOrder(ctx, ids)
			want := []int64{idOf["A"], idOf["B"], idOf["C"]}
			if tc.wantErr {
				if !errors.Is(err, ErrNotAPermutation) {
					t.Errorf("SetInstanceOrder() = %v, want an error wrapping ErrNotAPermutation", err)
				}
			} else {
				if err != nil {
					t.Fatalf("SetInstanceOrder() returned error: %v", err)
				}
				want = ids
			}
			if got := instanceIDsNow(t, s); !slices.Equal(got, want) {
				t.Errorf("Instances() ids = %v, want %v", got, want)
			}
		})
	}

	t.Run("no instances, empty list", func(t *testing.T) {
		s := openTestStore(t)
		if err := s.SetInstanceOrder(ctx, []int64{}); err != nil {
			t.Errorf("SetInstanceOrder([]) on an empty store = %v, want nil", err)
		}
	})
}

func TestInstanceDoesNotSerialiseItsToken(t *testing.T) {
	// From ticket 3 TokenEnc holds an AES-GCM ciphertext of a Jira API token.
	// Ticket 4 drives instances from a settings UI, where the obvious handler
	// hands the struct straight to json.NewEncoder.
	token := []byte("ciphertext-not-for-the-browser")
	inst := &Instance{
		ID: 1, Name: "Acme", SiteURL: "https://acme.atlassian.net",
		Email: "a@b.c", TokenEnc: token, CreatedAt: time.Now().UTC(),
	}

	encoded, err := json.Marshal(inst)
	if err != nil {
		t.Fatalf("json.Marshal() returned error: %v", err)
	}

	for _, leak := range []string{
		"TokenEnc",
		"api_token_enc",
		base64.StdEncoding.EncodeToString(token),
	} {
		if strings.Contains(string(encoded), leak) {
			t.Errorf("json.Marshal(Instance) = %s, want it to omit %q", encoded, leak)
		}
	}
}

func TestInstancesIsEmptyWhenNoneStored(t *testing.T) {
	s := openTestStore(t)

	all, err := s.Instances(context.Background())
	if err != nil {
		t.Fatalf("Instances() returned error: %v", err)
	}
	if len(all) != 0 {
		t.Errorf("len(Instances()) = %d, want 0", len(all))
	}
}

func TestUpdateInstanceChangesTheStoredRow(t *testing.T) {
	s := openTestStore(t)
	ctx := context.Background()
	inst := createTestInstance(t, s)

	if err := s.UpdateInstance(ctx, inst.ID, InstanceInput{
		Name: "Renamed", SiteURL: "https://new.example", Email: "new@b.c", TokenEnc: []byte{0x09},
	}); err != nil {
		t.Fatalf("UpdateInstance() returned error: %v", err)
	}

	stored, err := s.Instance(ctx, inst.ID)
	if err != nil {
		t.Fatalf("Instance() returned error: %v", err)
	}
	if stored.Name != "Renamed" {
		t.Errorf("Name = %q, want %q", stored.Name, "Renamed")
	}
	if stored.SiteURL != "https://new.example" {
		t.Errorf("SiteURL = %q, want %q", stored.SiteURL, "https://new.example")
	}
	if string(stored.TokenEnc) != string([]byte{0x09}) {
		t.Errorf("TokenEnc = %v, want %v", stored.TokenEnc, []byte{0x09})
	}
}

func TestDeleteInstanceRemovesTheRow(t *testing.T) {
	s := openTestStore(t)
	ctx := context.Background()
	inst := createTestInstance(t, s)

	if err := s.DeleteInstance(ctx, inst.ID); err != nil {
		t.Fatalf("DeleteInstance() returned error: %v", err)
	}

	if _, err := s.Instance(ctx, inst.ID); !errors.Is(err, sql.ErrNoRows) {
		t.Errorf("Instance() after delete returned %v, want an error wrapping sql.ErrNoRows", err)
	}
}

func TestMissingInstanceIsNotFound(t *testing.T) {
	// A silent no-op here would surface in ticket 4 as a settings form that
	// reports success and changes nothing.
	s := openTestStore(t)
	ctx := context.Background()
	const missing int64 = 4242

	cases := map[string]func() error{
		"Instance": func() error {
			_, err := s.Instance(ctx, missing)
			return err
		},
		"UpdateInstance": func() error {
			return s.UpdateInstance(ctx, missing, InstanceInput{
				Name: "x", SiteURL: "https://x.example", Email: "a@b.c", TokenEnc: []byte{0x01},
			})
		},
		"DeleteInstance": func() error {
			return s.DeleteInstance(ctx, missing)
		},
	}

	for name, call := range cases {
		t.Run(name, func(t *testing.T) {
			if err := call(); !errors.Is(err, sql.ErrNoRows) {
				t.Errorf("%s on a missing id returned %v, want an error wrapping sql.ErrNoRows", name, err)
			}
		})
	}
}

func TestCreateInstanceRejectsInputWithNoURL(t *testing.T) {
	s := openTestStore(t)

	_, err := s.CreateInstance(context.Background(), InstanceInput{
		Name: "Work", Email: "me@example.com", TokenEnc: []byte{0x01},
	})
	if !errors.Is(err, ErrInstanceNeedsURL) {
		t.Errorf("CreateInstance() error = %v, want ErrInstanceNeedsURL", err)
	}
}

func TestCreateInstanceStoresAbsentURLAsNull(t *testing.T) {
	s := openTestStore(t)

	inst, err := s.CreateInstance(context.Background(), InstanceInput{
		Name:       "Work",
		APIBaseURL: "https://api.atlassian.com/ex/jira/7c41e2b6",
		Email:      "me@example.com",
		TokenEnc:   []byte{0x01},
	})
	if err != nil {
		t.Fatalf("CreateInstance() returned error: %v", err)
	}

	// NULL, not "": the CHECK constraints reject the empty string, so a second
	// representation of absence would be a write that fails at runtime.
	var siteURL sql.NullString
	if err := s.db.QueryRow(
		`SELECT site_url FROM instances WHERE id = ?`, inst.ID,
	).Scan(&siteURL); err != nil {
		t.Fatalf("reading site_url: %v", err)
	}
	if siteURL.Valid {
		t.Errorf("site_url = %q, want NULL", siteURL.String)
	}
}

func TestSetInstanceAPIBasePersists(t *testing.T) {
	s := openTestStore(t)

	inst, err := s.CreateInstance(context.Background(), InstanceInput{
		Name: "Work", SiteURL: "https://example.atlassian.net",
		Email: "me@example.com", TokenEnc: []byte{0x01},
	})
	if err != nil {
		t.Fatalf("CreateInstance() returned error: %v", err)
	}

	const apiBase = "https://api.atlassian.com/ex/jira/7c41e2b6"
	if err := s.SetInstanceAPIBase(context.Background(), inst.ID, apiBase); err != nil {
		t.Fatalf("SetInstanceAPIBase() returned error: %v", err)
	}

	reloaded, err := s.Instance(context.Background(), inst.ID)
	if err != nil {
		t.Fatalf("Instance() returned error: %v", err)
	}
	if reloaded.APIBaseURL != apiBase {
		t.Errorf("APIBaseURL = %q, want %q", reloaded.APIBaseURL, apiBase)
	}
	if reloaded.SiteURL != "https://example.atlassian.net" {
		t.Errorf("SiteURL = %q, want it untouched", reloaded.SiteURL)
	}
}

func TestSetInstanceAPIBaseRejectsMissingID(t *testing.T) {
	s := openTestStore(t)

	err := s.SetInstanceAPIBase(context.Background(), 404, "https://api.atlassian.com/ex/jira/x")
	if !errors.Is(err, sql.ErrNoRows) {
		t.Errorf("SetInstanceAPIBase() error = %v, want sql.ErrNoRows", err)
	}
}

// TestDeletingAnInstanceCascades (migrate_test.go) already covers the same
// three child tables through raw SQL. This test's value is exercising the
// cascade through the DeleteInstance API instead. It lives in package store
// because only here can a child row be inserted directly.
func TestDeleteInstanceCascadesToChildren(t *testing.T) {
	s := openTestStore(t)

	inst, err := s.CreateInstance(context.Background(), InstanceInput{
		Name: "Work", SiteURL: "https://example.atlassian.net",
		Email: "me@example.com", TokenEnc: []byte{0x01},
	})
	if err != nil {
		t.Fatalf("CreateInstance() returned error: %v", err)
	}

	children := []struct {
		table string
		stmt  string
	}{
		{
			table: "pinned_issues",
			stmt: `INSERT INTO pinned_issues (instance_id, issue_key, created_at)
			       VALUES (?, 'AB-1', '2026-08-12T09:00:00Z')`,
		},
		{
			table: "time_entries",
			stmt: `INSERT INTO time_entries
			         (instance_id, issue_key, day, started_at, seconds, created_at, updated_at)
			       VALUES (?, 'AB-1', '2026-08-12', '2026-08-12T09:00:00Z', 3600,
			               '2026-08-12T09:00:00Z', '2026-08-12T09:00:00Z')`,
		},
		{
			table: "timers",
			stmt: `INSERT INTO timers (id, instance_id, issue_key, started_at)
			       VALUES (1, ?, 'AB-1', '2026-08-12T09:00:00Z')`,
		},
		{
			table: "issue_cache",
			stmt: `INSERT INTO issue_cache (instance_id, issue_key, summary, updated_at)
			       VALUES (?, 'AB-1', 'x', '2026-12-08T09:00:00Z')`,
		},
	}
	for _, child := range children {
		if _, err := s.db.Exec(child.stmt, inst.ID); err != nil {
			t.Fatalf("seeding %s: %v", child.table, err)
		}
	}

	if err := s.DeleteInstance(context.Background(), inst.ID); err != nil {
		t.Fatalf("DeleteInstance() returned error: %v", err)
	}

	for _, child := range children {
		t.Run(child.table, func(t *testing.T) {
			var remaining int
			if err := s.db.QueryRow(
				`SELECT count(*) FROM ` + child.table,
			).Scan(&remaining); err != nil {
				t.Fatalf("counting %s: %v", child.table, err)
			}
			if remaining != 0 {
				t.Errorf("%s has %d rows after deleting the instance, want 0", child.table, remaining)
			}
		})
	}
}

func hueString(h *int) string {
	if h == nil {
		return "<nil>"
	}

	return strconv.Itoa(*h)
}

func TestInstanceColourHue(t *testing.T) {
	cases := []struct {
		name string
		hue  *int
	}{
		{"never chosen", nil},
		{"zero is a hue", intPtr(0)},
		{"the top of the slider", intPtr(355)},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			s := openTestStore(t)
			ctx := context.Background()

			created, err := s.CreateInstance(ctx, InstanceInput{
				Name: "Northwind", SiteURL: "https://northwind.atlassian.net", Email: "a@b.c",
				TokenEnc: []byte{0x01}, ColourHue: tc.hue,
			})
			if err != nil {
				t.Fatalf("CreateInstance() returned error: %v", err)
			}
			if got, want := hueString(created.ColourHue), hueString(tc.hue); got != want {
				t.Errorf("created ColourHue = %s, want %s", got, want)
			}

			one, err := s.Instance(ctx, created.ID)
			if err != nil {
				t.Fatalf("Instance() returned error: %v", err)
			}
			if got, want := hueString(one.ColourHue), hueString(tc.hue); got != want {
				t.Errorf("Instance() ColourHue = %s, want %s", got, want)
			}

			all, err := s.Instances(ctx)
			if err != nil {
				t.Fatalf("Instances() returned error: %v", err)
			}
			if len(all) != 1 {
				t.Fatalf("Instances() returned %d rows, want 1", len(all))
			}
			if got, want := hueString(all[0].ColourHue), hueString(tc.hue); got != want {
				t.Errorf("Instances() ColourHue = %s, want %s", got, want)
			}
		})
	}

	t.Run("update overwrites the hue, and nil keeps it", func(t *testing.T) {
		s := openTestStore(t)
		ctx := context.Background()
		inst := createTestInstance(t, s)

		for _, step := range []struct{ hue, want *int }{{intPtr(40), intPtr(40)}, {nil, intPtr(40)}, {intPtr(0), intPtr(0)}} {
			if err := s.UpdateInstance(ctx, inst.ID, InstanceInput{
				Name: inst.Name, SiteURL: inst.SiteURL, Email: inst.Email,
				TokenEnc: inst.TokenEnc, ColourHue: step.hue,
			}); err != nil {
				t.Fatalf("UpdateInstance(%s) returned error: %v", hueString(step.hue), err)
			}
			stored, err := s.Instance(ctx, inst.ID)
			if err != nil {
				t.Fatalf("Instance() returned error: %v", err)
			}
			if got := hueString(stored.ColourHue); got != hueString(step.want) {
				t.Errorf("after UpdateInstance(%s) ColourHue = %s, want %s", hueString(step.hue), got, hueString(step.want))
			}
		}
	})
}

func TestInstanceColourHueOutsideTheSliderIsRefused(t *testing.T) {
	for _, hue := range []int{42, 360, -5} {
		t.Run(strconv.Itoa(hue), func(t *testing.T) {
			s := openTestStore(t)
			ctx := context.Background()

			_, err := s.CreateInstance(ctx, InstanceInput{
				Name: "Northwind", SiteURL: "https://northwind.atlassian.net", Email: "a@b.c",
				TokenEnc: []byte{0x01}, ColourHue: intPtr(hue),
			})
			if err == nil {
				t.Errorf("CreateInstance(ColourHue %d): err = nil, want a refusal", hue)
			}
			if all := instanceIDsNow(t, s); len(all) != 0 {
				t.Errorf("Instances() = %v, want none stored", all)
			}
		})
	}
}
