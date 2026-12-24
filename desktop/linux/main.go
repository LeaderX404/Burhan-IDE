// Linux-only local Studio preview. No external network, project file reads,
// shell commands, or executable selection from HTTP requests or documents.
package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

const maxSource = 32768
const maxFrame = 49152
const serverHash = "fa26f8380f5e6ac1bf282e6353e7bb88409ed791f004e0e4c840bc28288473c1"
const compilerHash = "9717e99cbc4d4c7ddec4c516ace066d7c6d986dd9ffc900d442b0b64d7fd09d2"
const uri = "file:///burhan-studio-snapshot.برهان"

// Optional packaging pin, set at build time for the adjacent trusted HTML.
var packagedEditorHash string

var unsupported = errors.New("unsupported native diagnostic limit")

type point struct {
	Line      int `json:"line"`
	Character int `json:"character"`
}
type diagnostic struct {
	Range struct {
		Start point `json:"start"`
		End   point `json:"end"`
	} `json:"range"`
	Message string `json:"message"`
	Source  string `json:"source"`
}
type envelope struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      *int            `json:"id"`
	Method  string          `json:"method"`
	Result  json.RawMessage `json:"result"`
	Error   json.RawMessage `json:"error"`
	Params  json.RawMessage `json:"params"`
}
type snapshot struct {
	Version int    `json:"version"`
	Source  string `json:"source"`
}
type result struct {
	Version     int          `json:"version"`
	Status      string       `json:"status"`
	Diagnostics []diagnostic `json:"diagnostics"`
}

func pinnedExecutable(path, digest string) error {
	if !filepath.IsAbs(path) {
		return errors.New("absolute path required")
	}
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil || !st.Mode().IsRegular() || st.Mode()&0111 == 0 || st.Size() > 4<<20 {
		return errors.New("invalid executable")
	}
	h := sha256.New()
	if _, err = io.Copy(h, f); err != nil {
		return err
	}
	if hex.EncodeToString(h.Sum(nil)) != digest {
		return errors.New("unexpected executable SHA-256")
	}
	return nil
}
func writeFrame(w io.Writer, method string, id *int, params any) error {
	m := map[string]any{"jsonrpc": "2.0", "method": method}
	if id != nil {
		m["id"] = *id
	}
	if params != nil {
		m["params"] = params
	}
	b, err := json.Marshal(m)
	if err != nil {
		return err
	}
	if len(b) > maxFrame {
		return unsupported
	}
	if _, err = fmt.Fprintf(w, "Content-Length: %d\r\n\r\n", len(b)); err != nil {
		return err
	}
	_, err = w.Write(b)
	return err
}
func readFrame(r *bufio.Reader) (envelope, error) {
	var out envelope
	n := -1
	for total := 0; ; {
		line, err := r.ReadSlice('\n')
		if err != nil {
			return out, err
		}
		total += len(line)
		if total > 4096 || !bytes.HasSuffix(line, []byte("\r\n")) {
			return out, errors.New("invalid LSP header")
		}
		if string(line) == "\r\n" {
			break
		}
		kv := strings.SplitN(string(line[:len(line)-2]), ":", 2)
		if len(kv) != 2 {
			return out, errors.New("invalid header field")
		}
		if strings.EqualFold(kv[0], "Content-Length") {
			if n != -1 {
				return out, errors.New("duplicate length")
			}
			n, err = strconv.Atoi(strings.TrimSpace(kv[1]))
			if err != nil || n < 1 || n > maxFrame {
				return out, errors.New("invalid length")
			}
		}
	}
	if n < 1 {
		return out, errors.New("missing length")
	}
	b := make([]byte, n)
	if _, err := io.ReadFull(r, b); err != nil {
		return out, err
	}
	if !utf8.Valid(b) {
		return out, errors.New("invalid UTF-8")
	}
	if err := json.Unmarshal(b, &out); err != nil || out.JSONRPC != "2.0" {
		return out, errors.New("invalid LSP response")
	}
	return out, nil
}
func id(v int) *int { return &v }
func runLSP(ctx context.Context, server, compiler string, s snapshot) ([]diagnostic, error) {
	if len(s.Source) > maxSource || !utf8.ValidString(s.Source) {
		return nil, unsupported
	}
	// Recheck the explicit trusted executables, never select paths from the request.
	if err := pinnedExecutable(server, serverHash); err != nil {
		return nil, err
	}
	if err := pinnedExecutable(compiler, compilerHash); err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, server, "--stdio", "--compiler", compiler)
	cmd.Env = []string{}
	cmd.Dir = "/"
	cmd.Stderr = io.Discard
	in, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	if err = cmd.Start(); err != nil {
		return nil, err
	}
	finished := false
	defer func() {
		in.Close()
		if !finished {
			_ = cmd.Process.Kill()
			_ = cmd.Wait()
		}
	}()
	r := bufio.NewReaderSize(out, 4096)
	if err = writeFrame(in, "initialize", id(1), map[string]any{}); err != nil {
		return nil, err
	}
	init, err := readFrame(r)
	if err != nil || init.ID == nil || *init.ID != 1 || len(init.Error) != 0 {
		return nil, errors.New("LSP initialize failed")
	}
	var caps struct {
		Capabilities struct {
			PositionEncoding string `json:"positionEncoding"`
			TextDocumentSync struct {
				Change    int  `json:"change"`
				OpenClose bool `json:"openClose"`
			} `json:"textDocumentSync"`
		} `json:"capabilities"`
	}
	if json.Unmarshal(init.Result, &caps) != nil || caps.Capabilities.PositionEncoding != "utf-16" || caps.Capabilities.TextDocumentSync.Change != 1 || !caps.Capabilities.TextDocumentSync.OpenClose {
		return nil, errors.New("missing LSP capabilities")
	}
	if err = writeFrame(in, "textDocument/didOpen", nil, map[string]any{"textDocument": map[string]any{"uri": uri, "version": s.Version, "languageId": "burhan", "text": s.Source}}); err != nil {
		return nil, err
	}
	var p struct {
		URI         string       `json:"uri"`
		Version     int          `json:"version"`
		Diagnostics []diagnostic `json:"diagnostics"`
	}
	msg, err := readFrame(r)
	if err != nil || msg.Method != "textDocument/publishDiagnostics" || json.Unmarshal(msg.Params, &p) != nil || p.URI != uri || p.Version != s.Version || p.Diagnostics == nil || len(p.Diagnostics) > 1 {
		return nil, errors.New("no valid native diagnostic")
	}
	for _, d := range p.Diagnostics {
		if d.Source != "burhan" || d.Message == "" || len(d.Message) > 8192 || d.Range.Start.Line < 0 || d.Range.Start.Character < 0 || d.Range.End.Line != d.Range.Start.Line || d.Range.End.Character < d.Range.Start.Character {
			return nil, errors.New("invalid diagnostic range")
		}
	}
	if err = writeFrame(in, "shutdown", id(2), nil); err != nil {
		return nil, err
	}
	end, err := readFrame(r)
	if err != nil || end.ID == nil || *end.ID != 2 || string(end.Result) != "null" || len(end.Error) != 0 {
		return nil, errors.New("shutdown failed")
	}
	if err = writeFrame(in, "exit", nil, nil); err != nil {
		return nil, err
	}
	in.Close()
	err = cmd.Wait()
	finished = true
	if err != nil {
		return nil, err
	}
	return p.Diagnostics, nil
}

func handler(html []byte, host, token, server, compiler string, mazalRoots ...string) http.Handler {
	root := ""
	if len(mazalRoots) == 1 {
		root = mazalRoots[0]
	}
	isolatedSlot := make(chan struct{}, 1)
	origin := "http://" + host
	script := `<script>Object.defineProperty(globalThis,"burhanNativeDiagnostics",{value:async function(source,version){const res=await fetch("/__burhan/diagnostic",{method:"POST",headers:{"Content-Type":"application/json","X-Burhan-Session":` + strconv.Quote(token) + `},body:JSON.stringify({source,version}),credentials:"same-origin",cache:"no-store",redirect:"error"});if(!res.ok)throw Error("native LSP unavailable");return res.json()},writable:false,configurable:false});</script>`
	if mazalAvailable(root) {
		script += `<script>Object.defineProperty(globalThis,"burhanNativeIsolated",{value:async function(wasm){const res=await fetch("/__burhan/isolated",{method:"POST",headers:{"Content-Type":"application/wasm","X-Burhan-Session":` + strconv.Quote(token) + `},body:wasm,credentials:"same-origin",cache:"no-store",redirect:"error"});if(!res.ok)throw Error("isolated host or receipt unavailable");return res.json()},writable:false,configurable:false});</script>`
		script += `<script>Object.defineProperty(globalThis,"burhanNativeApplication",{value:async function(wasm,metadata){const len=new Uint8Array(4);new DataView(len.buffer).setUint32(0,metadata.length);const res=await fetch("/__burhan/application",{method:"POST",headers:{"Content-Type":"application/octet-stream","X-Burhan-Session":` + strconv.Quote(token) + `},body:new Blob([len,metadata,wasm]),credentials:"same-origin",cache:"no-store",redirect:"error"});if(!res.ok)throw Error("application host unavailable");return res.json()},writable:false,configurable:false});</script>`
	}
	page := bytes.Replace(html, []byte("</head>"), []byte(script+"</head>"), 1)
	slot := make(chan struct{}, 1)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		if r.Host != host {
			http.Error(w, "invalid host", http.StatusForbidden)
			return
		}
		if r.URL.Path == "/" && r.Method == "GET" {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Header().Set("X-Frame-Options", "DENY")
			w.Write(page)
			return
		}
		if (r.URL.Path != "/__burhan/diagnostic" && r.URL.Path != "/__burhan/isolated" && r.URL.Path != "/__burhan/application") || r.Method != "POST" {
			http.NotFound(w, r)
			return
		}
		if r.Header.Get("Origin") != origin || subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Burhan-Session")), []byte(token)) != 1 {
			http.Error(w, "forbidden", 403)
			return
		}
		if r.URL.Path == "/__burhan/application" {
			applicationHTTP(w, r, root, isolatedSlot)
			return
		}
		if r.URL.Path == "/__burhan/isolated" {
			isolatedHTTP(w, r, root, isolatedSlot)
			return
		}
		if r.Header.Get("Content-Type") != "application/json" {
			http.Error(w, "forbidden", 403)
			return
		}
		select {
		case slot <- struct{}{}:
			defer func() { <-slot }()
		default:
			http.Error(w, "busy", 429)
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, 256<<10)
		defer r.Body.Close()
		var s snapshot
		d := json.NewDecoder(r.Body)
		d.DisallowUnknownFields()
		if d.Decode(&s) != nil || d.Decode(new(any)) != io.EOF || s.Version < 1 || s.Version > 2147483647 {
			http.Error(w, "invalid snapshot", 400)
			return
		}
		reply := result{Version: s.Version, Status: "ok", Diagnostics: []diagnostic{}}
		rows, err := runLSP(r.Context(), server, compiler, s)
		if errors.Is(err, unsupported) {
			reply.Status = "unsupported"
		} else if err != nil {
			http.Error(w, "native diagnostic failed", 502)
			return
		} else {
			reply.Diagnostics = rows
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(reply)
	})
}
func main() {
	htmlPath := flag.String("editor", "", "absolute path of trusted Studio single-file HTML")
	lsp := flag.String("lsp", "", "absolute path of released Linux LSP ELF")
	compiler := flag.String("compiler", "", "absolute path of qualified compiler seed")
	mazal := flag.String("mazal-root", "", "absolute path to trusted extracted Mazal 0.1.0 distribution")
	flag.Parse()
	bundled := flag.NFlag() == 0 && flag.NArg() == 0
	if bundled {
		exe, err := os.Executable()
		if err != nil {
			log.Fatal(err)
		}
		dir := filepath.Dir(exe)
		*htmlPath = filepath.Join(dir, "Burhan-Editor.html")
		*lsp = filepath.Join(dir, "burhan-lsp")
		*compiler = filepath.Join(dir, "بذرة1")
		*mazal = filepath.Join(dir, "Mazal")
	}
	if flag.NArg() != 0 || !filepath.IsAbs(*htmlPath) {
		log.Fatal("explicit absolute paths required")
	}
	for _, p := range []struct{ path, hash string }{{*lsp, serverHash}, {*compiler, compilerHash}} {
		if err := pinnedExecutable(p.path, p.hash); err != nil {
			log.Fatal(err)
		}
	}
	if *mazal != "" && !mazalAvailable(*mazal) {
		if !bundled {
			log.Fatal("Mazal provider pin mismatch")
		}
		*mazal = ""
	}
	html, err := os.ReadFile(*htmlPath)
	if err != nil || len(html) > 2<<20 || bytes.Count(html, []byte("</head>")) != 1 {
		log.Fatal("invalid trusted editor bundle")
	}
	if bundled {
		digest := sha256.Sum256(html)
		if packagedEditorHash == "" || hex.EncodeToString(digest[:]) != packagedEditorHash {
			log.Fatal("bundled editor SHA-256 mismatch; use a verified package or explicit paths")
		}
	}
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		log.Fatal(err)
	}
	token := make([]byte, 32)
	if _, err = rand.Read(token); err != nil {
		log.Fatal(err)
	}
	host := listener.Addr().String()
	srv := &http.Server{Handler: handler(html, host, hex.EncodeToString(token), *lsp, *compiler, *mazal), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 20 * time.Second, IdleTimeout: 30 * time.Second, MaxHeaderBytes: 8192}
	fmt.Println("Studio LSP (local only): http://" + host + "/")
	log.Fatal(srv.Serve(listener))
}
