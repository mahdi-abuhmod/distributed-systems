package coordinator

import (
	"context"
	"net"
	"net/http/httptest"
	"testing"
	"time"

	"example.com/ads/part3/pb"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

// These workers cannot finish the range: one closes without a terminal message
// and one reports exhaustion followed by a non-OK gRPC trailer.
type incompleteWorker struct {
	pb.UnimplementedWorkerServer
	failTrailer bool
}

func (w incompleteWorker) Search(req *pb.SearchRequest, stream pb.Worker_SearchServer) error {
	if !w.failTrailer {
		return nil
	}
	if err := stream.Send(&pb.SearchUpdate{Checked: req.Count, Outcome: &pb.SearchUpdate_Exhausted{Exhausted: &pb.Exhausted{}}}); err != nil {
		return err
	}
	return status.Error(codes.Unavailable, "failed after update")
}

func TestIncompleteRPCRequeuesEntireRange(t *testing.T) {
	for _, tc := range []struct {
		name        string
		failTrailer bool
	}{{"early EOF", false}, {"failed trailer", true}} {
		t.Run(tc.name, func(t *testing.T) {
			l, err := net.Listen("tcp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			server := grpc.NewServer()
			pb.RegisterWorkerServer(server, incompleteWorker{failTrailer: tc.failTrailer})
			go server.Serve(l)
			defer server.Stop()
			ctx, stop := context.WithTimeout(t.Context(), 5*time.Second)
			defer stop()
			c := New(ctx, 50, time.Second)
			j := c.submit("x", 5)
			w := &member{id: "broken", address: l.Addr().String(), alive: true}
			r := c.nextRange(j, w.id)
			attemptCtx, cancel := context.WithCancel(j.ctx)
			a := &assignment{job: j, r: r, cancel: cancel, number: 1}
			w.current = a
			c.search(attemptCtx, w, a)
			if j.checked != 0 || len(j.retries) != 1 || j.retries[0] != r || w.current != nil || j.state != running {
				t.Fatal("incomplete stream lost or committed a range")
			}
		})
	}
}

// The barrier leaves all streams open so the test can observe simultaneous work.
type blockingWorker struct {
	pb.UnimplementedWorkerServer
	started, stopped chan string
}

func (w blockingWorker) Search(req *pb.SearchRequest, stream pb.Worker_SearchServer) error {
	w.started <- req.JobId
	<-stream.Context().Done()
	w.stopped <- req.JobId
	return stream.Context().Err()
}

func TestDispatchOverlapsThreeJobsAndCancellationIsScoped(t *testing.T) {
	ctx, stop := context.WithTimeout(t.Context(), 5*time.Second)
	c := New(ctx, 100, time.Minute)
	w := blockingWorker{started: make(chan string, 3), stopped: make(chan string, 3)}
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		stop()
		t.Fatal(err)
	}
	rpc := grpc.NewServer()
	pb.RegisterWorkerServer(rpc, w)
	go rpc.Serve(l)
	defer func() { stop(); rpc.Stop(); c.searches.Wait() }()

	ids := make(map[string]bool)
	var target string
	for _, id := range []string{"one", "two", "three"} {
		target = c.submit(id, 6).id
		ids[target] = true
		_, err = c.RegisterWorker(ctx, &pb.Registration{Identity: &pb.WorkerIdentity{WorkerId: id, Session: id}, Address: l.Addr().String()})
		if err != nil {
			t.Fatal(err)
		}
	}
	c.schedule(time.Now())
	for range 3 {
		select {
		case id := <-w.started:
			if !ids[id] {
				t.Fatal("expected a distinct running job", id)
			}
			delete(ids, id)
		case <-ctx.Done():
			t.Fatal("jobs did not search concurrently")
		}
	}
	recorder := httptest.NewRecorder()
	c.Handler().ServeHTTP(recorder, httptest.NewRequest("DELETE", "/jobs/"+target, nil))
	if recorder.Code != 200 {
		t.Fatal(recorder.Code)
	}
	select {
	case id := <-w.stopped:
		if id != target {
			t.Fatal("wrong job stopped", id)
		}
	case <-ctx.Done():
		t.Fatal("worker failed to stop")
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	for _, j := range c.order {
		if j.id != target && (j.state != running || j.ctx.Err() != nil) {
			t.Fatal("unrelated job cancelled")
		}
	}
}
