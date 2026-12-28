package coordinator

import (
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestEmbeddedConsoleRoutes(t *testing.T) {
	handler := New(t.Context(), 100, time.Second).Handler()
	for _, test := range []struct {
		path, mediaType, marker string
	}{
		{"/", "text/html", "/ui/app.js"},
		{"/ui/style.css", "text/css", ".monitor"},
		{"/ui/app.js", "javascript", "new EventSource("},
	} {
		t.Run(test.path, func(t *testing.T) {
			w := httptest.NewRecorder()
			handler.ServeHTTP(w, httptest.NewRequest("GET", test.path, nil))
			if w.Code != 200 || !strings.Contains(w.Header().Get("Content-Type"), test.mediaType) || !strings.Contains(w.Body.String(), test.marker) {
				t.Fatalf("unexpected response for %s: %d %s", test.path, w.Code, w.Header().Get("Content-Type"))
			}
		})
	}
	for _, path := range []string{"/unregistered", "/ui/missing.js", "/jobs/missing/events"} {
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		if w.Code != 404 {
			t.Errorf("%s returned %d, want 404", path, w.Code)
		}
	}
}
