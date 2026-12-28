package worker

import (
	"context"
	"testing"
	"time"

	"example.com/ads/part3/pb"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

type captureStream struct {
	grpc.ServerStream
	ctx     context.Context
	updates []*pb.SearchUpdate
}

func (s *captureStream) Context() context.Context { return s.ctx }
func (s *captureStream) Send(update *pb.SearchUpdate) error {
	s.updates = append(s.updates, update)
	return nil
}

func TestSearchRejectsStaleOrInvalidAssignment(t *testing.T) {
	w := &Server{Session: "new", ProgressInterval: time.Hour}
	stream := &captureStream{ctx: t.Context()}
	req := &pb.SearchRequest{JobId: "j", Data: "sample", Session: "old", Difficulty: 8, Count: 1}
	if code := status.Code(w.Search(req, stream)); code != codes.FailedPrecondition {
		t.Fatal(code)
	}
	req.Session = "new"
	req.Start = ^uint64(0)
	req.Count = 2
	if code := status.Code(w.Search(req, stream)); code != codes.InvalidArgument {
		t.Fatal(code)
	}
	req.Count = 1
	w.busy.Store(true)
	if code := status.Code(w.Search(req, stream)); code != codes.ResourceExhausted {
		t.Fatal(code)
	}
	w.busy.Store(false)
	if err := w.Search(req, stream); err != nil {
		t.Fatal(err)
	}
	if len(stream.updates) != 1 || stream.updates[0].GetExhausted() == nil || stream.updates[0].Checked != 1 {
		t.Fatal(stream.updates)
	}
}

func TestSearchCancelledBeforeHashing(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	w := &Server{Session: "w", ProgressInterval: time.Hour}
	stream := &captureStream{ctx: ctx}
	req := &pb.SearchRequest{JobId: "j", Session: "w", Count: 100, Difficulty: 2}
	if code := status.Code(w.Search(req, stream)); code != codes.Canceled {
		t.Fatal(code)
	}
	if w.busy.Load() || len(stream.updates) != 0 {
		t.Fatal("cancelled assignment retained work")
	}
}
