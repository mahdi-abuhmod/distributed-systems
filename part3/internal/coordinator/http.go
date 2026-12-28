package coordinator

import (
	"embed"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"
)

//go:embed web/index.html web/app.js web/style.css
var webUI embed.FS

func (c *Coordinator) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		http.ServeFileFS(w, r, webUI, "web/index.html")
	})
	for _, asset := range []string{"app.js", "style.css"} {
		mux.HandleFunc("GET /ui/"+asset, func(w http.ResponseWriter, r *http.Request) {
			http.ServeFileFS(w, r, webUI, "web/"+asset)
		})
	}
	mux.HandleFunc("POST /jobs", c.createJob)
	mux.HandleFunc("GET /jobs", c.listJobs)
	mux.HandleFunc("GET /jobs/{id}", c.getJob)
	mux.HandleFunc("DELETE /jobs/{id}", c.cancelJob)
	mux.HandleFunc("GET /jobs/{id}/events", c.events)
	mux.HandleFunc("GET /workers", c.listWorkers)
	return mux
}

func respond(w http.ResponseWriter, code int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(value)
}
func problem(w http.ResponseWriter, code int, message string) {
	respond(w, code, map[string]string{"error": message})
}

func (c *Coordinator) createJob(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Data       *string `json:"data"`
		Difficulty int     `json:"difficulty"`
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&input); err != nil || input.Data == nil || input.Difficulty < 1 || input.Difficulty > 8 || dec.Decode(new(any)) != io.EOF {
		problem(w, 400, "expected one JSON object with string data and integer difficulty 1 through 8")
		return
	}
	j := c.submit(*input.Data, uint32(input.Difficulty))
	w.Header().Set("Location", "/jobs/"+j.id)
	respond(w, 202, map[string]string{"job_id": j.id})
}

func (c *Coordinator) listJobs(w http.ResponseWriter, _ *http.Request) {
	c.mu.Lock()
	jobs := make([]JobStatus, 0, len(c.order))
	for _, j := range c.order {
		jobs = append(jobs, j.snapshot())
	}
	c.mu.Unlock()
	respond(w, 200, jobs)
}

func (c *Coordinator) getJob(w http.ResponseWriter, r *http.Request) {
	c.mu.Lock()
	j := c.jobs[r.PathValue("id")]
	if j == nil {
		c.mu.Unlock()
		problem(w, 404, "unknown job")
		return
	}
	v := j.snapshot()
	c.mu.Unlock()
	respond(w, 200, v)
}

func (c *Coordinator) cancelJob(w http.ResponseWriter, r *http.Request) {
	c.mu.Lock()
	j := c.jobs[r.PathValue("id")]
	if j == nil {
		c.mu.Unlock()
		problem(w, 404, "unknown job")
		return
	}
	if j.state != running {
		c.mu.Unlock()
		problem(w, 409, "job already finished")
		return
	}
	j.finish(cancelled, nil)
	v := j.snapshot()
	c.mu.Unlock()
	respond(w, 200, v)
}

func (c *Coordinator) listWorkers(w http.ResponseWriter, _ *http.Request) {
	c.mu.Lock()
	workers := make([]map[string]any, 0, len(c.workers))
	for _, id := range c.workerIDs() {
		workers = append(workers, c.workers[id].view())
	}
	c.mu.Unlock()
	respond(w, 200, workers)
}

func (c *Coordinator) events(w http.ResponseWriter, r *http.Request) {
	c.mu.Lock()
	j := c.jobs[r.PathValue("id")]
	c.mu.Unlock()
	if j == nil {
		problem(w, 404, "unknown job")
		return
	}

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	rc := http.NewResponseController(w)
	for {
		c.mu.Lock()
		view, changed := j.snapshot(), j.changed
		c.mu.Unlock()
		name := "progress"
		if view.Status != running {
			name = "final"
		}
		data, _ := json.Marshal(view)
		rc.SetWriteDeadline(time.Now().Add(5 * time.Second))
		if _, err := fmt.Fprintf(w, "event: %s\ndata: %s\n\n", name, data); err != nil {
			return
		}
		if err := rc.Flush(); err != nil {
			return
		}
		rc.SetWriteDeadline(time.Time{})
		if name == "final" {
			return
		}
		select {
		case <-r.Context().Done():
			return
		case <-c.ctx.Done():
			return
		case <-changed:
		}
	}
}
