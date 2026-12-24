// Typed request broker. The guest never listens on a socket: Studio's
// authenticated loopback host forwards one bounded request/event as data
// arguments to the existing Mazal sandbox, not as commands or host paths.
package main

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

const maxAppMetadata = 16384
const maxAppBody = 262144

var eventID = regexp.MustCompile("^[a-z0-9_-]{1,64}$")

type applicationRequest struct {
	Kind   string `json:"kind"`
	Method string `json:"method,omitempty"`
	Target string `json:"target,omitempty"`
	Body   string `json:"body,omitempty"`
	Event  string `json:"event,omitempty"`
	State  string `json:"state,omitempty"`
}

func safeArg(s string, max int) bool {
	return utf8.ValidString(s) && len(s) <= max && !strings.ContainsRune(s, 0) && !strings.ContainsRune(s, utf8.RuneError)
}
func appArguments(req applicationRequest) ([]string, error) {
	bad := errors.New("invalid application request")
	switch req.Kind {
	case "http":
		if req.Event != "" || req.State != "" || !safeArg(req.Target, 2048) || !safeArg(req.Body, 4096) ||
			!strings.HasPrefix(req.Target, "/") || strings.HasPrefix(req.Target, "//") || strings.ContainsAny(req.Target, "#\\") ||
			strings.IndexFunc(req.Target, unicode.IsControl) >= 0 {
			return nil, bad
		}
		switch req.Method {
		case "GET", "HEAD", "POST", "PUT", "PATCH", "DELETE":
		default:
			return nil, bad
		}
		if (req.Method == "GET" || req.Method == "HEAD") && req.Body != "" {
			return nil, bad
		}
		u, err := url.ParseRequestURI(req.Target)
		if err != nil || u.IsAbs() || u.Host != "" {
			return nil, bad
		}
		return []string{req.Method, req.Target, req.Body}, nil
	case "gui":
		if req.Method != "" || req.Target != "" || req.Body != "" || !eventID.MatchString(req.Event) || !safeArg(req.State, 4096) {
			return nil, bad
		}
		if req.Event == "open" && req.State != "" {
			return nil, bad
		}
		return []string{req.Event, req.State}, nil
	default:
		return nil, bad
	}
}

type guiControl struct {
	Kind  string  `json:"kind"`
	Label *string `json:"label"`
	ID    string  `json:"id,omitempty"`
}
type guiResponse struct {
	Schema   string       `json:"schema"`
	Title    string       `json:"title"`
	State    *string      `json:"state"`
	Controls []guiControl `json:"controls"`
}

func validateApplicationOutput(kind string, out []byte) error {
	bad := errors.New("invalid application response")
	if !utf8.Valid(out) || bytes.IndexByte(out, 0) >= 0 {
		return bad
	}
	if kind == "http" {
		fields := bytes.SplitN(out, []byte("\n"), 4)
		if len(fields) != 4 || string(fields[0]) != "mazal.http.v1" || len(fields[1]) != 3 || len(fields[3]) > maxAppBody {
			return bad
		}
		status, err := strconv.Atoi(string(fields[1]))
		if err != nil || status < 200 || status > 599 {
			return bad
		}
		switch string(fields[2]) {
		case "text/plain", "text/plain; charset=utf-8", "text/html", "text/html; charset=utf-8":
		case "application/json", "application/json; charset=utf-8":
			if !json.Valid(fields[3]) {
				return bad
			}
		default:
			return bad
		}
		return nil
	}
	if kind != "gui" || len(out) > 65536 {
		return bad
	}
	var view guiResponse
	d := json.NewDecoder(bytes.NewReader(out))
	d.DisallowUnknownFields()
	if d.Decode(&view) != nil || d.Decode(new(any)) != io.EOF || view.Schema != "mazal.view.v1" ||
		!safeArg(view.Title, 256) || view.Title == "" || view.State == nil || !safeArg(*view.State, 4096) || view.Controls == nil || len(view.Controls) > 32 {
		return bad
	}
	seen := map[string]bool{}
	for _, c := range view.Controls {
		if c.Label == nil || !safeArg(*c.Label, 4096) {
			return bad
		}
		if c.Kind == "text" {
			if c.ID != "" {
				return bad
			}
		} else if c.Kind == "button" {
			if *c.Label == "" || !eventID.MatchString(c.ID) || c.ID == "open" || seen[c.ID] {
				return bad
			}
			seen[c.ID] = true
		} else {
			return bad
		}
	}
	return nil
}

type applicationReply struct {
	mazalResult
	RequestSHA string `json:"request_sha256"`
	Protocol   string `json:"protocol"`
}

func applicationHTTP(w http.ResponseWriter, r *http.Request, root string, slot chan struct{}) {
	if !mazalAvailable(root) {
		http.Error(w, "Mazal unavailable", 503)
		return
	}
	if r.Header.Get("Content-Type") != "application/octet-stream" || r.URL.RawQuery != "" {
		http.Error(w, "invalid application envelope", 400)
		return
	}
	select {
	case slot <- struct{}{}:
		defer func() { <-slot }()
	default:
		http.Error(w, "isolated runner busy", 429)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, int64(maxModule+maxAppMetadata+4))
	defer r.Body.Close()
	var prefix [4]byte
	if _, err := io.ReadFull(r.Body, prefix[:]); err != nil {
		http.Error(w, "invalid application envelope", 400)
		return
	}
	n := binary.BigEndian.Uint32(prefix[:])
	if n == 0 || n > maxAppMetadata {
		http.Error(w, "invalid metadata size", 400)
		return
	}
	raw := make([]byte, n)
	if _, err := io.ReadFull(r.Body, raw); err != nil || !utf8.Valid(raw) {
		http.Error(w, "invalid metadata", 400)
		return
	}
	var req applicationRequest
	d := json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	if d.Decode(&req) != nil || d.Decode(new(any)) != io.EOF {
		http.Error(w, "invalid metadata", 400)
		return
	}
	args, err := appArguments(req)
	if err != nil {
		http.Error(w, "invalid application request", 400)
		return
	}
	module, err := io.ReadAll(io.LimitReader(r.Body, maxModule+1))
	if err != nil || len(module) < 8 || len(module) > maxModule || !bytes.Equal(module[:8], []byte{0, 97, 115, 109, 1, 0, 0, 0}) {
		http.Error(w, "invalid Wasm", 400)
		return
	}
	if err = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(60 * time.Second)); err != nil && !errors.Is(err, http.ErrNotSupported) {
		http.Error(w, "cannot set response deadline", 503)
		return
	}
	result, err := runMazal(root, module, args...)
	if err != nil {
		http.Error(w, "isolated host or receipt failed", 502)
		return
	}
	var receipt mazalReceipt
	if json.Unmarshal(result.Receipt, &receipt) != nil {
		http.Error(w, "invalid receipt", 502)
		return
	}
	reply := applicationReply{mazalResult: result, RequestSHA: shaBytes(raw), Protocol: "ok"}
	if receipt.Exit != 0 {
		reply.Protocol = "guest-failure"
	} else if validateApplicationOutput(req.Kind, result.Stdout) != nil {
		reply.Protocol = "invalid"
	}
	// The request SHA is bridge evidence only. It does not alter or
	// overstate Mazal v1's module/log receipt, which does not bind argv.
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(reply)
}
