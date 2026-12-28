package coordinator

import (
	"context"
	"encoding/json"
	"math"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"example.com/ads/part3/pb"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

func TestHTTPContract(t *testing.T) {
	c := New(t.Context(), 10, time.Second)
	route := c.Handler()
	call := func(method, path, body string, code int) string {
		t.Helper()
		w := httptest.NewRecorder()
		route.ServeHTTP(w, httptest.NewRequest(method, path, strings.NewReader(body)))
		if w.Code != code {
			t.Fatalf("%s %s: got %d, want %d: %s", method, path, w.Code, code, w.Body.String())
		}
		return w.Body.String()
	}
	for _, s := range []string{`{}`, `{"difficulty":2}`, `{"data":null,"difficulty":2}`, `{"data":"x","difficulty":0}`, `{"data":"x","difficulty":9}`, `{"data":"x","difficulty":1.5}`, `{"data":"x","difficulty":1}{}`, "{"} {
		call("POST", "/jobs", s, 400)
	}
	call("GET", "/jobs/missing", "", 404)
	call("DELETE", "/jobs/missing", "", 404)
	call("GET", "/jobs/missing/events", "", 404)
	body := call("POST", "/jobs", `{"data":"","difficulty":8}`, 202)
	var accepted struct {
		ID string `json:"job_id"`
	}
	if err := json.Unmarshal([]byte(body), &accepted); err != nil || accepted.ID == "" {
		t.Fatal(body)
	}
	path := "/jobs/" + accepted.ID
	call("GET", path, "", 200)
	call("DELETE", path, "", 200)
	call("DELETE", path, "", 409)
	events := call("GET", path+"/events", "", 200)
	if !strings.Contains(events, "event: final") || !strings.Contains(events, cancelled) {
		t.Fatal(events)
	}
	if body := call("GET", "/jobs", "", 200); !strings.Contains(body, accepted.ID) {
		t.Fatal(body)
	}
}

func TestRangeAllocationAndRetries(t *testing.T) {
	c := New(t.Context(), 10, time.Second)
	j := c.submit("x", 1)
	r := c.nextRange(j, "a")
	if r.start != 0 || r.count != 10 || c.nextRange(j, "b").start != 10 {
		t.Fatal("non-contiguous ranges")
	}
	r.lastWorker = "a"
	j.retries = []*nonceRange{r}
	c.workers["b"] = &member{alive: true}
	if c.nextRange(j, "a").start != 20 || c.nextRange(j, "b") != r {
		t.Fatal("range not reassigned intact")
	}
	j.next = math.MaxUint64 - 2
	last := c.nextRange(j, "a")
	if last.count != 3 || c.nextRange(j, "b") != nil {
		t.Fatal("range wrapped at uint64 boundary")
	}
}

func TestProgressAndInvalidUpdates(t *testing.T) {
	c := New(t.Context(), 100, time.Second)
	j := c.submit("x", 2)
	r := c.nextRange(j, "a")
	progress := func(n uint64) *pb.SearchUpdate {
		return &pb.SearchUpdate{Checked: n, Outcome: &pb.SearchUpdate_Progress{Progress: &pb.Progress{}}}
	}
	for _, n := range []uint64{50, 20, 75} {
		if _, err := j.apply(r, progress(n), 0); err != nil {
			t.Fatal(err)
		}
	}
	if j.checked != 75 {
		t.Fatal("retry double-counted")
	}
	for _, u := range []*pb.SearchUpdate{
		progress(9), progress(101), {Checked: 75},
		{Checked: 75, Outcome: &pb.SearchUpdate_Exhausted{Exhausted: &pb.Exhausted{}}},
		{Checked: 80, Outcome: &pb.SearchUpdate_Found{Found: &pb.Solution{Nonce: 79, Hash: "bad"}}},
		{Checked: 80, Outcome: &pb.SearchUpdate_Found{Found: &pb.Solution{Nonce: 700}}},
	} {
		if _, err := j.apply(r, u, 10); err == nil {
			t.Fatalf("accepted %v", u)
		}
	}
	if j.checked != 75 || j.state != running {
		t.Fatal("invalid update changed state")
	}
	done, err := j.apply(r, &pb.SearchUpdate{Checked: 100, Outcome: &pb.SearchUpdate_Exhausted{Exhausted: &pb.Exhausted{}}}, 75)
	if !done || err != nil || j.checked != 100 {
		t.Fatal("complete range rejected")
	}
}

func TestHeartbeatExpiresActiveRangeAndFencesOldSession(t *testing.T) {
	c := New(t.Context(), 100, time.Second)
	reg := &pb.Registration{Identity: &pb.WorkerIdentity{WorkerId: "w", Session: "first"}, Address: "localhost:9000"}
	if _, err := c.RegisterWorker(t.Context(), reg); err != nil {
		t.Fatal(err)
	}
	if _, err := c.Heartbeat(t.Context(), reg.Identity); err != nil {
		t.Fatal(err)
	}
	j := c.submit("x", 4)
	ctx, cancel := context.WithCancel(j.ctx)
	w := c.workers["w"]
	a := &assignment{job: j, r: c.nextRange(j, "w"), cancel: cancel}
	w.current = a
	c.schedule(w.lastSeen.Add(2 * time.Second))
	if ctx.Err() == nil || w.alive || w.current != nil || len(j.retries) != 1 || j.retries[0] != a.r {
		t.Fatal("lost range on timeout")
	}
	old := reg.Identity
	reg.Identity = &pb.WorkerIdentity{WorkerId: "w", Session: "second"}
	if _, err := c.RegisterWorker(t.Context(), reg); err != nil {
		t.Fatal(err)
	}
	if _, err := c.Heartbeat(t.Context(), old); status.Code(err) != codes.FailedPrecondition {
		t.Fatal("old session heartbeat accepted")
	}
}
