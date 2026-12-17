package server

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/dgerrese/ThatApp/internal/crypto"
	"github.com/dgerrese/ThatApp/internal/store"
)

// slotsFrom decodes one endpoint's body into each instance's colour slot.
type slotsFrom func(t *testing.T, body []byte) map[int64]int

func decodeInto(t *testing.T, body []byte, v any) {
	t.Helper()

	if err := json.Unmarshal(body, v); err != nil {
		t.Fatalf("decoding %s: %v", body, err)
	}
}

// TestColourSlotSurvivesReorderAndDelete: a colour belongs to its instance.
// Before the reorder, position and slot agree, so only the reorder and the
// delete can tell a DTO that sends the position from one that sends the slot.
func TestColourSlotSurvivesReorderAndDelete(t *testing.T) {
	const day = "2026-12-16"
	srv, db, a := serverInZone(t, "Europe/Amsterdam", time.Date(2026, 12, 16, 12, 0, 0, 0, time.UTC))
	sealer, err := crypto.NewSealer(make([]byte, crypto.KeySize))
	if err != nil {
		t.Fatalf("building sealer: %v", err)
	}
	b := seedInstance(t, db, sealer, "B", "https://b.atlassian.net", "https://api.b")
	c := seedInstance(t, db, sealer, "C", "https://c.atlassian.net", "https://api.c")
	for _, inst := range []*store.Instance{a, b, c} {
		seedEntry(t, db, store.EntryInput{
			InstanceID: inst.ID, IssueKey: "E-1", Day: day,
			StartedAt: time.Date(2026, 12, 16, 9, 0, 0, 0, time.UTC), Seconds: 600,
		})
		seedPin(t, db, inst.ID, "P-1")
	}
	if _, _, _, err := db.StartTimer(context.Background(), b.ID, "T-1",
		time.Date(2026, 12, 16, 11, 0, 0, 0, time.UTC), srv.cfg.Location, store.TimerClose{}); err != nil {
		t.Fatalf("starting the timer: %v", err)
	}

	endpoints := []struct {
		path  string
		slots slotsFrom
	}{
		{"/api/instances", func(t *testing.T, body []byte) map[int64]int {
			var dto instanceListDTO
			decodeInto(t, body, &dto)
			got := map[int64]int{}
			for _, inst := range dto.Instances {
				got[inst.ID] = inst.ColourSlot
			}
			return got
		}},
		{"/api/entries?from=" + day + "&to=" + day, func(t *testing.T, body []byte) map[int64]int {
			var dto entriesResponse
			decodeInto(t, body, &dto)
			got := map[int64]int{}
			for _, e := range dto.Entries {
				got[e.InstanceID] = e.InstanceColourSlot
			}
			return got
		}},
		{"/api/pins", func(t *testing.T, body []byte) map[int64]int {
			var dto []pinDTO
			decodeInto(t, body, &dto)
			got := map[int64]int{}
			for _, p := range dto {
				got[p.InstanceID] = p.InstanceColourSlot
			}
			return got
		}},
		{"/api/week?start=2026-12-14", func(t *testing.T, body []byte) map[int64]int {
			var dto weekRollupDTO
			decodeInto(t, body, &dto)
			got := map[int64]int{}
			for _, row := range dto.Rows {
				got[row.InstanceID] = row.InstanceColourSlot
			}
			return got
		}},
		{"/api/timer", func(t *testing.T, body []byte) map[int64]int {
			var dto timerStateResponse
			decodeInto(t, body, &dto)
			if dto.Running == nil {
				t.Fatalf("no running timer in %s", body)
			}
			return map[int64]int{dto.Running.InstanceID: dto.Running.InstanceColourSlot}
		}},
	}

	check := func(t *testing.T, point string, aDeleted bool) {
		t.Helper()
		want := map[int64]int{a.ID: 0, b.ID: 1, c.ID: 2}
		if aDeleted {
			delete(want, a.ID)
		}
		for _, ep := range endpoints {
			t.Run(point+" "+ep.path, func(t *testing.T) {
				rec := callWeek(t, srv, ep.path)
				if rec.Code != http.StatusOK {
					t.Fatalf("status = %d; body %s", rec.Code, rec.Body)
				}
				got := ep.slots(t, rec.Body.Bytes())
				if _, ok := got[b.ID]; !ok {
					t.Fatalf("B is missing from %v", got)
				}
				if ep.path != "/api/timer" && len(got) != len(want) {
					t.Fatalf("instances = %v, want %v", got, want)
				}
				for id, slot := range got {
					if slot != want[id] {
						t.Errorf("instance %d slot = %d, want %d", id, slot, want[id])
					}
				}
			})
		}
	}

	check(t, "before", false)

	if rec := putInstanceOrder(t, srv, fmt.Sprintf(`{"ids":[%d,%d,%d]}`, c.ID, a.ID, b.ID)); rec.Code != http.StatusNoContent {
		t.Fatalf("reorder status = %d; body %s", rec.Code, rec.Body)
	}
	check(t, "after reorder", false)

	del := httptest.NewRecorder()
	srv.ServeHTTP(del, httptest.NewRequest(http.MethodDelete, fmt.Sprintf("/api/instances/%d", a.ID), nil))
	if del.Code != http.StatusNoContent {
		t.Fatalf("delete status = %d; body %s", del.Code, del.Body)
	}
	check(t, "after delete", true)
}

// huesFrom decodes one endpoint's body into each instance's chosen hue.
type huesFrom func(t *testing.T, body []byte) map[int64]*int

func chooseHue(t *testing.T, db *store.Store, inst *store.Instance, hue int) {
	t.Helper()

	if err := db.UpdateInstance(context.Background(), inst.ID, store.InstanceInput{
		Name: inst.Name, SiteURL: inst.SiteURL, APIBaseURL: inst.APIBaseURL,
		Email: inst.Email, TokenEnc: inst.TokenEnc, ColourHue: &hue,
	}); err != nil {
		t.Fatalf("choosing hue %d for %s: %v", hue, inst.Name, err)
	}
}

// TestChosenHueReachesEveryDTO: B's hue is 0, which an int with omitempty or a
// truthiness check would drop; C's is 40. Neither is any slot's ramp hue, so a
// DTO cannot pass by sending the slot's colour.
func TestChosenHueReachesEveryDTO(t *testing.T) {
	const day = "2026-12-16"
	srv, db, a := serverInZone(t, "Europe/Amsterdam", time.Date(2026, 12, 16, 12, 0, 0, 0, time.UTC))
	sealer, err := crypto.NewSealer(make([]byte, crypto.KeySize))
	if err != nil {
		t.Fatalf("building sealer: %v", err)
	}
	b := seedInstance(t, db, sealer, "B", "https://b.atlassian.net", "https://api.b")
	c := seedInstance(t, db, sealer, "C", "https://c.atlassian.net", "https://api.c")
	for _, inst := range []*store.Instance{a, b, c} {
		seedEntry(t, db, store.EntryInput{
			InstanceID: inst.ID, IssueKey: "E-1", Day: day,
			StartedAt: time.Date(2026, 12, 16, 9, 0, 0, 0, time.UTC), Seconds: 600,
		})
		seedPin(t, db, inst.ID, "P-1")
	}
	if _, _, _, err := db.StartTimer(context.Background(), b.ID, "T-1",
		time.Date(2026, 12, 16, 11, 0, 0, 0, time.UTC), srv.cfg.Location, store.TimerClose{}); err != nil {
		t.Fatalf("starting the timer: %v", err)
	}
	chooseHue(t, db, b, 0)
	chooseHue(t, db, c, 40)

	endpoints := []struct {
		path string
		hues huesFrom
	}{
		{"/api/instances", func(t *testing.T, body []byte) map[int64]*int {
			var dto instanceListDTO
			decodeInto(t, body, &dto)
			got := map[int64]*int{}
			for _, inst := range dto.Instances {
				got[inst.ID] = inst.ColourHue
			}
			return got
		}},
		{"/api/entries?from=" + day + "&to=" + day, func(t *testing.T, body []byte) map[int64]*int {
			var dto entriesResponse
			decodeInto(t, body, &dto)
			got := map[int64]*int{}
			for _, e := range dto.Entries {
				got[e.InstanceID] = e.InstanceColourHue
			}
			return got
		}},
		{"/api/pins", func(t *testing.T, body []byte) map[int64]*int {
			var dto []pinDTO
			decodeInto(t, body, &dto)
			got := map[int64]*int{}
			for _, p := range dto {
				got[p.InstanceID] = p.InstanceColourHue
			}
			return got
		}},
		{"/api/week?start=2026-12-14", func(t *testing.T, body []byte) map[int64]*int {
			var dto weekRollupDTO
			decodeInto(t, body, &dto)
			got := map[int64]*int{}
			for _, row := range dto.Rows {
				got[row.InstanceID] = row.InstanceColourHue
			}
			return got
		}},
		{"/api/timer", func(t *testing.T, body []byte) map[int64]*int {
			var dto timerStateResponse
			decodeInto(t, body, &dto)
			if dto.Running == nil {
				t.Fatalf("no running timer in %s", body)
			}
			return map[int64]*int{dto.Running.InstanceID: dto.Running.InstanceColourHue}
		}},
	}

	zero, forty := 0, 40
	want := map[int64]*int{a.ID: nil, b.ID: &zero, c.ID: &forty}
	for _, ep := range endpoints {
		t.Run(ep.path, func(t *testing.T) {
			rec := callWeek(t, srv, ep.path)
			if rec.Code != http.StatusOK {
				t.Fatalf("status = %d; body %s", rec.Code, rec.Body)
			}
			got := ep.hues(t, rec.Body.Bytes())
			if _, ok := got[b.ID]; !ok {
				t.Fatalf("B is missing from %v", got)
			}
			if ep.path != "/api/timer" && len(got) != len(want) {
				t.Fatalf("got %d instances, want %d", len(got), len(want))
			}
			for id, hue := range got {
				if hueText(hue) != hueText(want[id]) {
					t.Errorf("instance %s hue = %s, want %s", nameOf(id, a, b, c), hueText(hue), hueText(want[id]))
				}
			}
		})
	}
}

func nameOf(id int64, insts ...*store.Instance) string {
	for _, inst := range insts {
		if inst.ID == id {
			return inst.Name
		}
	}
	return fmt.Sprint(id)
}
