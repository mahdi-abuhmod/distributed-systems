package coordinator

import (
	"context"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log"
	"time"

	"example.com/ads/part3/internal/pow"
	"example.com/ads/part3/pb"
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials/insecure"
)

// Run owns dispatch. Each worker gets at most one active assignment.
func (c *Coordinator) Run() {
	ticker := time.NewTicker(min(c.timeout/4, 250*time.Millisecond))
	defer ticker.Stop()
	defer c.searches.Wait()
	for {
		select {
		case <-c.ctx.Done():
			return
		case <-ticker.C:
		case <-c.wake:
		}
		if c.ctx.Err() != nil {
			return
		}
		c.schedule(time.Now())
	}
}

func (c *Coordinator) schedule(now time.Time) {
	c.mu.Lock()
	defer c.mu.Unlock()
	for _, w := range c.workers {
		if w.alive && now.Sub(w.lastSeen) >= c.timeout {
			w.alive = false
			log.Printf("heartbeat expired worker=%s", w.id)
			if w.current != nil {
				c.release(w, w.current, errors.New("heartbeat timeout"))
			}
		}
	}
	for _, id := range c.workerIDs() {
		w := c.workers[id]
		if !w.alive || w.current != nil || now.Before(w.retryAfter) {
			continue
		}
		for i := 0; i < len(c.order); i++ {
			idx := (c.cursor + i) % len(c.order)
			j := c.order[idx]
			if j.state != running {
				continue
			}
			r := c.nextRange(j, w.id)
			if r == nil {
				continue
			}
			c.cursor = (idx + 1) % len(c.order)
			c.attempt++
			ctx, cancel := context.WithCancel(j.ctx)
			a := &assignment{job: j, r: r, number: c.attempt, cancel: cancel}
			w.current = a
			log.Printf("assign job=%s worker=%s attempt=%d %s previous_worker=%q", j.id, w.id, a.number, r, r.lastWorker)
			c.searches.Add(1)
			go func() { defer c.searches.Done(); c.search(ctx, w, a) }()
			break
		}
	}
}

func (c *Coordinator) nextRange(j *job, workerID string) *nonceRange {
	for i, r := range j.retries {
		if r.lastWorker == workerID && c.otherAlive(workerID) {
			continue
		}
		j.retries = append(j.retries[:i], j.retries[i+1:]...)
		return r
	}
	if j.spaceAllocated {
		return nil
	}
	r := &nonceRange{start: j.next, count: c.rangeSize}
	// Represent the last interval by length so even MaxUint64 is searchable.
	if c.rangeSize-1 >= ^j.next {
		r.count = ^j.next + 1
		j.spaceAllocated = true
	} else {
		j.next += r.count
	}
	return r
}

func (c *Coordinator) otherAlive(id string) bool {
	for key, w := range c.workers {
		if key != id && w.alive {
			return true
		}
	}
	return false
}

func (c *Coordinator) search(ctx context.Context, w *member, a *assignment) {
	err := c.receive(ctx, w, a)
	c.mu.Lock()
	defer c.mu.Unlock()
	if w.current == a {
		c.release(w, a, err)
	}
}

// release must run under mu. An invalidated attempt can never requeue twice.
func (c *Coordinator) release(w *member, a *assignment, err error) {
	a.cancel()
	w.current = nil
	if err != nil && a.job.state == running && c.ctx.Err() == nil {
		a.r.lastWorker = w.id
		a.job.retries = append(a.job.retries, a.r)
		w.retryAfter = time.Now().Add(500 * time.Millisecond)
		log.Printf("requeue job=%s worker=%s attempt=%d %s reason=%v", a.job.id, w.id, a.number, a.r, err)
	}
	c.signal()
}

func (c *Coordinator) receive(ctx context.Context, w *member, a *assignment) error {
	conn, err := grpc.NewClient(w.address, grpc.WithTransportCredentials(insecure.NewCredentials()))
	if err != nil {
		return err
	}
	defer conn.Close()
	j := a.job
	stream, err := pb.NewWorkerClient(conn).Search(ctx, &pb.SearchRequest{JobId: j.id, Attempt: a.number, Data: j.data, Difficulty: j.difficulty, Start: a.r.start, Count: a.r.count, Session: w.session})
	if err != nil {
		return err
	}
	var previous uint64
	for {
		update, err := stream.Recv()
		if err != nil {
			return fmt.Errorf("search ended before terminal update: %w", err)
		}
		// An exhausted range is complete only when the RPC also ends successfully.
		// A verified solution, on the other hand, can terminate the job immediately.
		if update.GetExhausted() != nil {
			_, tailErr := stream.Recv()
			if tailErr == nil {
				return errors.New("extra update after exhausted range")
			}
			if !errors.Is(tailErr, io.EOF) {
				return fmt.Errorf("exhausted range stream failed: %w", tailErr)
			}
		}
		c.mu.Lock()
		if w.current != a || j.state != running {
			c.mu.Unlock()
			return context.Canceled
		}
		done, err := j.apply(a.r, update, previous)
		c.mu.Unlock()
		if done || err != nil {
			return err
		}
		previous = update.Checked
	}
}

// Retries may repeat a prefix. Only the newly confirmed suffix increases checked.
func (j *job) apply(r *nonceRange, u *pb.SearchUpdate, previous uint64) (bool, error) {
	if u.Checked < previous || u.Checked > r.count {
		return false, errors.New("invalid progress count")
	}
	done := false
	var solution *pb.Solution
	switch u.Outcome.(type) {
	case *pb.SearchUpdate_Progress:
	case *pb.SearchUpdate_Exhausted:
		if u.Checked != r.count {
			return false, errors.New("incomplete exhausted range")
		}
		done = true
	case *pb.SearchUpdate_Found:
		solution = u.GetFound()
		if solution == nil || solution.Nonce < r.start || solution.Nonce-r.start >= r.count || u.Checked != solution.Nonce-r.start+1 {
			return false, errors.New("nonce outside reported search")
		}
		digest := pow.New(j.data).Sum(solution.Nonce)
		if !pow.Matches(digest, j.difficulty) || solution.Hash != hex.EncodeToString(digest[:]) {
			return false, errors.New("invalid proof")
		}
		done = true
	default:
		return false, errors.New("missing update outcome")
	}
	if u.Checked > r.high {
		j.checked += u.Checked - r.high
		r.high = u.Checked
	}
	if solution != nil {
		j.finish(found, solution)
	} else {
		j.publish()
	}
	return done, nil
}
