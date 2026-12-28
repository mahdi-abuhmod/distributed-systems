package coordinator

import (
	"context"
	"crypto/rand"
	"fmt"
	"log"
	"net"
	"sort"
	"strconv"
	"sync"
	"time"

	"example.com/ads/part3/pb"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

const (
	running   = "RUNNING"
	found     = "FOUND"
	cancelled = "CANCELLED"
)

type Coordinator struct {
	pb.UnimplementedCoordinatorServer
	mu        sync.Mutex
	ctx       context.Context
	jobs      map[string]*job
	order     []*job
	workers   map[string]*member
	cursor    int
	attempt   uint64
	rangeSize uint64
	timeout   time.Duration
	wake      chan struct{}
	searches  sync.WaitGroup
}

type job struct {
	id, data, state string
	difficulty      uint32
	ctx             context.Context
	cancel          context.CancelFunc
	started, ended  time.Time
	next, checked   uint64
	spaceAllocated  bool
	retries         []*nonceRange
	solution        *pb.Solution
	changed         chan struct{}
}

type nonceRange struct {
	start, count, high uint64
	lastWorker         string
}

type assignment struct {
	job    *job
	r      *nonceRange
	number uint64
	cancel context.CancelFunc
}

type member struct {
	id, session, address string
	lastSeen, retryAfter time.Time
	alive                bool
	current              *assignment
}

func New(ctx context.Context, rangeSize uint64, timeout time.Duration) *Coordinator {
	return &Coordinator{ctx: ctx, rangeSize: rangeSize, timeout: timeout, jobs: make(map[string]*job), workers: make(map[string]*member), wake: make(chan struct{}, 1)}
}

func (c *Coordinator) signal() {
	select {
	case c.wake <- struct{}{}:
	default:
	}
}

// Caller holds mu when publishing a change. Slow SSE clients read the latest snapshot.
func (j *job) publish() { close(j.changed); j.changed = make(chan struct{}) }

func (c *Coordinator) submit(data string, d uint32) *job {
	c.mu.Lock()
	defer c.mu.Unlock()
	ctx, cancel := context.WithCancel(c.ctx)
	j := &job{id: rand.Text(), data: data, difficulty: d, state: running, ctx: ctx, cancel: cancel, started: time.Now(), changed: make(chan struct{})}
	c.jobs[j.id] = j
	c.order = append(c.order, j)
	c.signal()
	return j
}

func (j *job) finish(state string, solution *pb.Solution) {
	j.state, j.solution, j.ended = state, solution, time.Now()
	j.retries = nil
	j.cancel()
	j.publish()
	log.Printf("job=%s status=%s checked=%d", j.id, state, j.checked)
}

type JobStatus struct {
	ID         string  `json:"job_id"`
	Status     string  `json:"status"`
	Difficulty uint32  `json:"difficulty"`
	Checked    uint64  `json:"nonces_checked"`
	Elapsed    float64 `json:"elapsed_seconds"`
	Nonce      *uint64 `json:"nonce,omitempty"`
	Hash       string  `json:"hash,omitempty"`
}

func (j *job) snapshot() JobStatus {
	end := j.ended
	if end.IsZero() {
		end = time.Now()
	}
	v := JobStatus{ID: j.id, Status: j.state, Difficulty: j.difficulty, Checked: j.checked, Elapsed: end.Sub(j.started).Seconds()}
	if j.solution != nil {
		nonce := j.solution.Nonce
		v.Nonce = &nonce
		v.Hash = j.solution.Hash
	}
	return v
}

func (c *Coordinator) RegisterWorker(_ context.Context, req *pb.Registration) (*pb.Empty, error) {
	id := req.GetIdentity()
	host, port, err := net.SplitHostPort(req.Address)
	n, parseErr := strconv.Atoi(port)
	if id.GetWorkerId() == "" || id.GetSession() == "" || err != nil || host == "" || parseErr != nil || n < 1 || n > 65535 {
		return nil, status.Error(codes.InvalidArgument, "worker ID, session and reachable host:port required")
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	w := c.workers[id.WorkerId]
	if w != nil && w.alive {
		if w.session != id.Session || w.address != req.Address {
			return nil, status.Error(codes.AlreadyExists, "worker ID already registered")
		}
		w.lastSeen = time.Now()
		return &pb.Empty{}, nil
	}
	c.workers[id.WorkerId] = &member{id: id.WorkerId, session: id.Session, address: req.Address, alive: true, lastSeen: time.Now()}
	log.Printf("registered worker=%s address=%s", id.WorkerId, req.Address)
	c.signal()
	return &pb.Empty{}, nil
}

func (c *Coordinator) Heartbeat(_ context.Context, id *pb.WorkerIdentity) (*pb.Empty, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	w := c.workers[id.WorkerId]
	if w == nil || !w.alive || w.session != id.Session {
		return nil, status.Error(codes.FailedPrecondition, "registration required")
	}
	w.lastSeen = time.Now()
	return &pb.Empty{}, nil
}

func (c *Coordinator) workerIDs() []string {
	ids := make([]string, 0, len(c.workers))
	for id := range c.workers {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	return ids
}

func (w *member) view() map[string]any {
	result := map[string]any{"worker_id": w.id, "address": w.address, "alive": w.alive, "last_heartbeat": w.lastSeen, "assignment": nil}
	if a := w.current; a != nil {
		result["assignment"] = map[string]any{"job_id": a.job.id, "attempt": a.number, "start": a.r.start, "count": a.r.count}
	}
	return result
}

func (r *nonceRange) String() string { return fmt.Sprintf("start=%d count=%d", r.start, r.count) }
