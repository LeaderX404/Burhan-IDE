package main

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
)

type fakeTransport func(*http.Request) (*http.Response, error)

func (f fakeTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func TestLocalOrigin(t *testing.T) {
	for _, uri := range []string{appURL, appURL + "#code=example"} {
		if !localDocument(uri) {
			t.Fatalf("rejected own shell %s", uri)
		}
	}
	for _, uri := range []string{"http://burhan-editor.invalid/index.html", "https://burhan-editor.invalid.local/index.html", "https://burhan-editor.invalid:443/index.html", appURL + "?x=1", "https://burhan-editor.invalid/other", "https://evil@burhan-editor.invalid/index.html", "file:///C:/index.html"} {
		if localDocument(uri) {
			t.Fatalf("accepted other origin/path %s", uri)
		}
	}
}
func feedResponse(code int, body string, headers http.Header) *http.Response {
	return &http.Response{StatusCode: code, Body: io.NopCloser(strings.NewReader(body)), Header: headers}
}
func TestFeed(t *testing.T) {
	cases := []struct {
		name, body     string
		success, newer bool
	}{
		{"new", `{"schema":"burhan.desktop.release.v1","version":"0.10.0","download":"https://updates.example/next.zip"}`, true, true},
		{"same", `{"schema":"burhan.desktop.release.v1","version":"` + version + `","download":"https://updates.example/next.zip"}`, true, false},
		{"other-origin", `{"schema":"burhan.desktop.release.v1","version":"0.2.0","download":"https://other.example/next.zip"}`, false, false},
		{"noncanonical", `{"schema":"burhan.desktop.release.v1","version":"0.02.0","download":"https://updates.example/next.zip"}`, false, false},
		{"extra object", `{"schema":"burhan.desktop.release.v1","version":"0.2.0","download":"https://updates.example/next.zip"}{}`, false, false},
		{"oversize", strings.Repeat(" ", feedLimit+1), false, false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			_, newer, e := checkFeed(context.Background(), "https://updates.example/feed.json", fakeTransport(func(r *http.Request) (*http.Response, error) {
				if r.Header.Get("Authorization") != "" || r.Header.Get("Cookie") != "" {
					t.Fatal("unexpected credentials")
				}
				return feedResponse(200, c.body, nil), nil
			}))
			if (e == nil) != c.success || newer != c.newer {
				t.Fatalf("newer=%v, error=%v", newer, e)
			}
		})
	}
}
func TestNoRedirectOrPlainHTTP(t *testing.T) {
	calls := 0
	stub := fakeTransport(func(r *http.Request) (*http.Response, error) {
		calls++
		return feedResponse(302, "", http.Header{"Location": []string{"https://other.example/feed.json"}}), nil
	})
	if _, _, e := checkFeed(context.Background(), "https://updates.example/feed.json", stub); e == nil || calls != 1 {
		t.Fatal("redirect followed")
	}
	if _, _, e := checkFeed(context.Background(), "http://updates.example/feed.json", stub); e == nil || calls != 1 {
		t.Fatal("plaintext request not blocked")
	}
}
