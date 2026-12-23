package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
)

// Use a real, trusted TLS connection on loopback, without publishing a feed
// or following the download URL. The client trusts only this test server.
func TestPreviewUpdateHTTPS(t *testing.T) {
	var landingRequests atomic.Int32
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "" || r.Header.Get("Cookie") != "" {
			t.Error("unexpected credentials in update request")
		}
		switch r.URL.Path {
		case "/landing":
			landingRequests.Add(1)
			w.WriteHeader(http.StatusNoContent)
		case "/redirect":
			http.Redirect(w, r, "/landing", http.StatusFound)
		case "/same", "/new", "/preview", "/foreign":
			versions := map[string]string{"/same": version, "/new": "0.2.1", "/preview": "0.2.0-preview.3", "/foreign": "0.2.1"}
			destination := "https://" + r.Host + "/landing"
			if r.URL.Path == "/foreign" {
				destination = "https://other.invalid/landing"
			}
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(Feed{Schema: "burhan.desktop.release.v1", Version: versions[r.URL.Path], Download: destination})
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	for _, tc := range []struct {
		path         string
		valid, newer bool
	}{
		{"/same", true, false}, {"/new", true, true}, {"/preview", false, false},
		{"/foreign", false, false}, {"/redirect", false, false},
	} {
		t.Run(tc.path, func(t *testing.T) {
			feed, newer, err := checkFeed(context.Background(), server.URL+tc.path, server.Client().Transport)
			if (err == nil) != tc.valid || newer != tc.newer {
				t.Fatalf("valid=%v newer=%v err=%v", err == nil, newer, err)
			}
			if newer && feed.Download != server.URL+"/landing" {
				t.Fatalf("unexpected landing-page URL: %s", feed.Download)
			}
		})
	}
	if n := landingRequests.Load(); n != 0 {
		t.Fatalf("update check made %d requests to landing page", n)
	}
}
