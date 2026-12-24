package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func inputs(t *testing.T) (string, string) {
	t.Helper()
	lsp, compiler := os.Getenv("BURHAN_LSP"), os.Getenv("BURHAN_COMPILER")
	if lsp == "" || compiler == "" {
		t.Skip("requires the released native LSP and compiler")
	}
	return lsp, compiler
}
func TestActualLSP(t *testing.T) {
	lsp, compiler := inputs(t)
	for _, s := range []snapshot{{1, "اطبع \"ع🙂\"، )\n"}, {2, "ارفض(\"لا تشغّل المصدر\")\n"}} {
		got, err := runLSP(context.Background(), lsp, compiler, s)
		if err != nil {
			t.Fatal(err)
		}
		if s.Version == 1 {
			if len(got) != 1 || got[0].Range.Start.Line != 0 || got[0].Range.Start.Character != 12 || got[0].Range.End.Character != 13 {
				t.Fatalf("%+v", got)
			}
		} else if len(got) != 0 {
			t.Fatal(got)
		}
	}
	if _, err := runLSP(context.Background(), lsp, compiler, snapshot{3, strings.Repeat(" ", 32769)}); err != unsupported {
		t.Fatal("large source accepted", err)
	}
	// Excess JSON escaping must not allow an illegal LSP body.
	if _, err := runLSP(context.Background(), lsp, compiler, snapshot{4, strings.Repeat("\\", 32768)}); err != unsupported {
		t.Fatal("oversized frame accepted", err)
	}
}
func TestHostOnly(t *testing.T) {
	lsp, compiler := inputs(t)
	const host = "127.0.0.1:12345"
	const token = "fixture-token"
	h := handler([]byte("<html><head></head><body>local</body></html>"), host, token, lsp, compiler)
	body := `{"version":7,"source":"اطبع 1"}`
	req := func(origin, auth, hostname, payload string) (int, string) {
		r := httptest.NewRequest(http.MethodPost, "http://"+hostname+"/__burhan/diagnostic", strings.NewReader(payload))
		r.Header.Set("Origin", origin)
		r.Header.Set("X-Burhan-Session", auth)
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w.Code, w.Body.String()
	}
	for _, x := range [][3]string{{"http://evil.invalid", token, host}, {"http://" + host, "", host}, {"http://" + host, token, "elsewhere.invalid"}} {
		if code, _ := req(x[0], x[1], x[2], body); code != 403 {
			t.Fatal("untrusted origin accepted", code)
		}
	}
	if code, _ := req("http://"+host, token, host, `{"version":7,"source":"اطبع 1","compiler":"/bin/sh"}`); code != 400 {
		t.Fatal("untrusted compiler field accepted", code)
	}
	code, value := req("http://"+host, token, host, body)
	var r result
	if code != 200 || json.Unmarshal([]byte(value), &r) != nil || r.Status != "ok" || r.Version != 7 || r.Diagnostics == nil || len(r.Diagnostics) != 0 {
		t.Fatal(code, value)
	}
}
