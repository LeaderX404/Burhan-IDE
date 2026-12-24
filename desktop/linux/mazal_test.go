package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func mazalInputs(t *testing.T) (string, []byte) {
	t.Helper()
	root := os.Getenv("BURHAN_MAZAL")
	if root == "" {
		t.Skip("requires actual Mazal distribution")
	}
	b, e := os.ReadFile(filepath.Join(root, "أمثلة", "مرحبا.wasm"))
	if e != nil {
		t.Fatal(e)
	}
	return root, b
}
func TestActualMazal(t *testing.T) {
	root, module := mazalInputs(t)
	r, e := runMazal(root, module)
	if e != nil {
		t.Fatal(e)
	}
	var receipt mazalReceipt
	if json.Unmarshal(r.Receipt, &receipt) != nil || receipt.Exit != 0 || receipt.SHA != shaBytes(module) ||
		!bytes.Contains(r.Stdout, []byte("مرحبًا من مَعْزَل")) {
		t.Fatalf("unexpected receipt %s, stdout %q", r.Receipt, r.Stdout)
	}
	// Malformed module with valid header must not masquerade as success.
	broken := append(append([]byte{}, module[:8]...), 0xff)
	result, e := runMazal(root, broken)
	if e != nil || json.Unmarshal(result.Receipt, &receipt) != nil || receipt.Exit == 0 {
		t.Fatalf("missing verified negative receipt: %v %s", e, result.Receipt)
	}
}
func TestMazalHTTP(t *testing.T) {
	root, module := mazalInputs(t)
	host := "127.0.0.1:12345"
	token := "fixture"
	h := handler([]byte("<head></head>"), host, token, "", "", root)
	req := func(origin, auth, typ, path string, b []byte) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "http://"+host+path, bytes.NewReader(b))
		r.Header.Set("Origin", origin)
		r.Header.Set("X-Burhan-Session", auth)
		r.Header.Set("Content-Type", typ)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}
	for _, q := range []struct {
		o, a, t, p string
		code       int
	}{
		{"http://evil.invalid", token, "application/wasm", "/__burhan/isolated", 403},
		{"http://" + host, "", "application/wasm", "/__burhan/isolated", 403},
		{"http://" + host, token, "application/json", "/__burhan/isolated", 400},
		{"http://" + host, token, "application/wasm", "/__burhan/isolated?path=/etc/passwd", 400},
		{"http://" + host, token, "application/wasm", "/__burhan/other", 404},
	} {
		if w := req(q.o, q.a, q.t, q.p, module); w.Code != q.code {
			t.Fatal(w.Code, w.Body.String())
		}
	}
	if w := req("http://"+host, token, "application/wasm", "/__burhan/isolated", []byte("not wasm")); w.Code != 400 {
		t.Fatal(w.Code)
	}
	w := req("http://"+host, token, "application/wasm", "/__burhan/isolated", module)
	var result mazalResult
	if w.Code != http.StatusOK || json.Unmarshal(w.Body.Bytes(), &result) != nil || len(result.Receipt) == 0 {
		t.Fatal(w.Code, w.Body.String())
	}
	if !bytes.Contains(result.Stdout, []byte("مرحبًا")) {
		t.Fatal(string(result.Stdout))
	}
}
func TestReceiptRejectsTamper(t *testing.T) {
	dir := t.TempDir()
	b := []byte("test")
	if err := os.WriteFile(filepath.Join(dir, "module.wasm"), b, 0600); err != nil {
		t.Fatal(err)
	}
	for _, f := range []string{"stdout", "stderr"} {
		if err := os.WriteFile(filepath.Join(dir, f), []byte{}, 0600); err != nil {
			t.Fatal(err)
		}
	}
	empty := shaBytes(nil)
	r := mazalReceipt{"mazal.result.v1", "burhan-wasm-isolated-v1", shaBytes(b), 1, mazalStream{"stdout", 0, empty}, mazalStream{"stderr", 0, empty}}
	raw, _ := json.Marshal(r)
	if _, e := verifyMazalReceipt(raw, dir, shaBytes(b), 1); e != nil {
		t.Fatal(e)
	}
	if err := os.WriteFile(filepath.Join(dir, "stdout"), []byte("changed"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, e := verifyMazalReceipt(raw, dir, shaBytes(b), 1); e == nil {
		t.Fatal("tampering accepted")
	}
}

// Exercise actual HTTP transport: the site's normal write deadline would
// expire during this real native run, but the isolated route resets its own.
// The short diagnostic deadline is not changed globally.
func TestSeparateMazalDeadline(t *testing.T) {
	root, module := mazalInputs(t)
	s := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		isolatedHTTP(w, r, root, make(chan struct{}, 1))
	}))
	s.Config.WriteTimeout = time.Millisecond
	s.Start()
	defer s.Close()
	req, e := http.NewRequest("POST", s.URL, bytes.NewReader(module))
	if e != nil {
		t.Fatal(e)
	}
	req.Header.Set("Content-Type", "application/wasm")
	response, e := s.Client().Do(req)
	if e != nil {
		t.Fatal(e)
	}
	defer response.Body.Close()
	b, e := io.ReadAll(response.Body)
	if e != nil || response.StatusCode != 200 || !bytes.Contains(b, []byte("receipt")) {
		t.Fatal(response.StatusCode, string(b), e)
	}
}
