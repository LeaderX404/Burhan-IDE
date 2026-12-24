package main

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func appEnvelope(request []byte, module []byte) []byte {
	data := make([]byte, 4)
	binary.BigEndian.PutUint32(data, uint32(len(request)))
	return append(append(data, request...), module...)
}
func TestAppContract(t *testing.T) {
	for _, r := range []applicationRequest{
		{Kind: "http", Method: "GET", Target: "http://example.invalid/"},
		{Kind: "http", Method: "GET", Target: "//example.invalid"},
		{Kind: "http", Method: "GET", Target: "/\r\nX: y"},
		{Kind: "http", Method: "GET", Target: "/", Body: "body"},
		{Kind: "http", Method: "POST", Target: "/", Body: strings.Repeat("x", 4097)},
		{Kind: "gui", Event: "open", State: "1"},
		{Kind: "gui", Event: "/bin/sh"},
		{Kind: "gui", Event: "plus", State: "a\x00b"},
	} {
		if _, err := appArguments(r); err == nil {
			t.Fatalf("accepted %+v", r)
		}
	}
	if a, e := appArguments(applicationRequest{Kind: "http", Method: "POST", Target: "/a?q=%D8%B3", Body: "مرحبا"}); e != nil || a[2] != "مرحبا" {
		t.Fatal(a, e)
	}
	for _, v := range []string{
		"mazal.http.v1\n200\ntext/plain\nمرحبًا",
		"mazal.http.v1\n422\napplication/json\n{\"ok\":false}",
	} {
		if err := validateApplicationOutput("http", []byte(v)); err != nil {
			t.Fatal(err)
		}
	}
	for _, v := range []string{
		"mazal.http.v1\n200\ntext/html\r\n<a>bad",
		"mazal.http.v1\n200\napplication/javascript\nalert(1)",
		"mazal.http.v1\n100\ntext/plain\nbad",
		"mazal.http.v1\n200\napplication/json\nnot-json",
	} {
		if validateApplicationOutput("http", []byte(v)) == nil {
			t.Fatal("accepted malformed HTTP", v)
		}
	}
	for _, v := range []string{
		`{"schema":"mazal.view.v1","title":"x","controls":[]}`,
		`{"schema":"mazal.view.v1","title":"x","state":"","controls":[{"kind":"script","label":"bad"}]}`,
		`{"schema":"mazal.view.v1","title":"x","state":"","controls":[{"kind":"button","label":"bad","id":"open"}]}`,
		`{"schema":"mazal.view.v1","title":"x","state":"","controls":[{"kind":"button","label":"a","id":"x"},{"kind":"button","label":"b","id":"x"}]}`,
	} {
		if validateApplicationOutput("gui", []byte(v)) == nil {
			t.Fatal("accepted malformed GUI", v)
		}
	}
}
func TestActualApplicationBroker(t *testing.T) {
	root, _ := mazalInputs(t)
	dir := os.Getenv("BURHAN_APP_FIXTURES")
	if dir == "" {
		t.Skip("requires pinned real app fixtures")
	}
	service, e := os.ReadFile(filepath.Join(dir, "خدمة.wasm"))
	if e != nil {
		t.Fatal(e)
	}
	gui, e := os.ReadFile(filepath.Join(dir, "واجهة.wasm"))
	if e != nil {
		t.Fatal(e)
	}
	const host = "127.0.0.1:12345"
	h := handler([]byte("<head></head>"), host, "token", "", "", root)
	call := func(origin, auth string, metadata, module []byte) (int, applicationReply) {
		r := httptest.NewRequest("POST", "http://"+host+"/__burhan/application", bytes.NewReader(appEnvelope(metadata, module)))
		r.Header.Set("Origin", origin)
		r.Header.Set("X-Burhan-Session", auth)
		r.Header.Set("Content-Type", "application/octet-stream")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		var result applicationReply
		if w.Code == 200 && json.Unmarshal(w.Body.Bytes(), &result) != nil {
			t.Fatal(w.Body.String())
		}
		return w.Code, result
	}
	for _, r := range []struct {
		req      string
		guest    []byte
		marker   string
		protocol string
	}{
		{`{"kind":"http","method":"GET","target":"/"}`, service, "200\ntext/html", "ok"},
		{`{"kind":"http","method":"POST","target":"/api/v1/echo/7?name=%D8%B3","body":"مرحبا"}`, service, "201\ntext/plain", "ok"},
		{`{"kind":"http","method":"POST","target":"/api/v1/echo/no"}`, service, "422\ntext/plain", "ok"},
		{`{"kind":"http","method":"GET","target":"/missing"}`, service, "404\ntext/plain", "ok"},
		{`{"kind":"gui","event":"open","state":""}`, gui, `"state":"0"`, "ok"},
		{`{"kind":"gui","event":"plus","state":"0"}`, gui, `"state":"1"`, "ok"},
		{`{"kind":"gui","event":"unknown","state":"0"}`, gui, "", "guest-failure"},
		{`{"kind":"http","method":"GET","target":"/"}`, gui, "", "guest-failure"},
	} {
		code, reply := call("http://"+host, "token", []byte(r.req), r.guest)
		if code != 200 || reply.RequestSHA != shaBytes([]byte(r.req)) || reply.Protocol != r.protocol || !bytes.Contains(reply.Stdout, []byte(r.marker)) {
			t.Fatalf("%d %s %q", code, reply.Protocol, reply.Stdout)
		}
		var receipt mazalReceipt
		if json.Unmarshal(reply.Receipt, &receipt) != nil || receipt.SHA != shaBytes(r.guest) || receipt.Stdout.SHA != shaBytes(reply.Stdout) {
			t.Fatal("mismatched receipt")
		}
	}
	code, _ := call("http://evil.invalid", "token", []byte(`{"kind":"gui","event":"open"}`), gui)
	if code != 403 {
		t.Fatal(code)
	}
	code, _ = call("http://"+host, "token", []byte(`{"kind":"http","method":"GET","target":"/","argv":["x"]}`), service)
	if code != 400 {
		t.Fatal(code)
	}
}
