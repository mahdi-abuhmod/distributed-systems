package worker

import (
	"context"
	"encoding/hex"
	"log"
	"sync/atomic"
	"time"

	"example.com/ads/part3/internal/pow"
	"example.com/ads/part3/pb"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

type Server struct {
	pb.UnimplementedWorkerServer
	ID, Session      string
	ProgressInterval time.Duration
	busy             atomic.Bool
}

func (s *Server) Search(req *pb.SearchRequest, stream pb.Worker_SearchServer) (err error) {
	if req.Session != s.Session {
		return status.Error(codes.FailedPrecondition, "worker session changed")
	}
	if req.JobId == "" || req.Count == 0 || req.Count-1 > ^req.Start || req.Difficulty < 1 || req.Difficulty > 8 {
		return status.Error(codes.InvalidArgument, "invalid search parameters")
	}
	if !s.busy.CompareAndSwap(false, true) {
		return status.Error(codes.ResourceExhausted, "worker already searching")
	}
	defer s.busy.Store(false)
	ctx := stream.Context()
	var checked uint64
	log.Printf("search started worker=%s job=%s attempt=%d start=%d count=%d", s.ID, req.JobId, req.Attempt, req.Start, req.Count)
	defer func() {
		if err != nil {
			log.Printf("search stopped worker=%s job=%s attempt=%d checked=%d error=%v", s.ID, req.JobId, req.Attempt, checked, err)
		}
	}()
	hasher := pow.New(req.Data)
	nextUpdate := time.Now().Add(s.ProgressInterval)
	for checked < req.Count {
		if err := ctx.Err(); err != nil {
			return status.FromContextError(err).Err()
		}
		// Sample the progress clock periodically; cancellation is checked on every nonce.
		if checked%256 == 0 {
			if time.Now().After(nextUpdate) {
				if err := stream.Send(&pb.SearchUpdate{Checked: checked, Outcome: &pb.SearchUpdate_Progress{Progress: &pb.Progress{}}}); err != nil {
					return err
				}
				nextUpdate = time.Now().Add(s.ProgressInterval)
			}
		}
		nonce := req.Start + checked
		digest := hasher.Sum(nonce)
		checked++
		if pow.Matches(digest, req.Difficulty) {
			log.Printf("solution worker=%s job=%s attempt=%d nonce=%d hash=%x", s.ID, req.JobId, req.Attempt, nonce, digest)
			return stream.Send(&pb.SearchUpdate{Checked: checked, Outcome: &pb.SearchUpdate_Found{Found: &pb.Solution{Nonce: nonce, Hash: hex.EncodeToString(digest[:])}}})
		}
	}
	return stream.Send(&pb.SearchUpdate{Checked: checked, Outcome: &pb.SearchUpdate_Exhausted{Exhausted: &pb.Exhausted{}}})
}

// Maintain runs independently of Search, including while the worker is busy.
func Maintain(ctx context.Context, client pb.CoordinatorClient, reg *pb.Registration, interval time.Duration) {
	registered := false
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for ctx.Err() == nil {
		call, cancel := context.WithTimeout(ctx, interval)
		var err error
		if registered {
			_, err = client.Heartbeat(call, reg.Identity)
		} else {
			_, err = client.RegisterWorker(call, reg)
			if err == nil {
				log.Printf("registered worker=%s address=%s", reg.Identity.WorkerId, reg.Address)
			}
		}
		cancel()
		registered = err == nil
		if err != nil && ctx.Err() == nil {
			log.Printf("worker=%s membership error=%v", reg.Identity.WorkerId, err)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
