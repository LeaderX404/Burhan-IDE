// Fixed Mazal 0.1.0 Wasm invocation. Ordinary Run accepts only module bytes;
// the separate typed application broker supplies bounded guest data arguments.
// No request selects a host path, command, environment or arbitrary argv.
package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"time"
)

const mazalHash = "30b528cf8b95420cfaf8c6896d4c5f1a7b4e6acd2a20a7248ef556c9ff8855ba"
const maxModule = (8 << 20) - 1
const maxLogs = 1 << 20

type mazalStream struct {
	File  string `json:"file"`
	Bytes int    `json:"bytes"`
	SHA   string `json:"sha256"`
}

type mazalReceipt struct {
	Schema  string      `json:"schema"`
	Backend string      `json:"backend"`
	SHA     string      `json:"module_sha256"`
	Exit    int         `json:"exit_status"`
	Stdout  mazalStream `json:"stdout"`
	Stderr  mazalStream `json:"stderr"`
}

type mazalResult struct {
	Receipt []byte `json:"receipt"`
	Stdout  []byte `json:"stdout"`
	Stderr  []byte `json:"stderr"`
}

func shaBytes(b []byte) string {
	h := sha256.Sum256(b)
	return hex.EncodeToString(h[:])
}

func limitedFile(path string, max int) ([]byte, error) {
	st, err := os.Lstat(path)
	if err != nil || !st.Mode().IsRegular() || st.Size() > int64(max) {
		return nil, errors.New("invalid audit file")
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, int64(max)+1))
	if err != nil || len(b) > max {
		return nil, errors.New("audit file exceeds limit")
	}
	return b, nil
}

type boundedBuffer struct {
	bytes.Buffer
	max int
}

func (b *boundedBuffer) Write(p []byte) (int, error) {
	if len(p) > b.max-b.Len() {
		return 0, errors.New("Mazal response exceeds limit")
	}
	return b.Buffer.Write(p)
}

func mazalCommand(ctx context.Context, exe string, args ...string) ([]byte, int, error) {
	cmd := exec.CommandContext(ctx, exe, args...)
	cmd.Env = []string{}
	cmd.Dir = "/"
	// No interactive native stop is advertised. The outer watchdog covers
	// unexpected supervisor hangs; normal runs use Mazal's own supervision.
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true, Pdeathsig: syscall.SIGKILL}
	cmd.Cancel = func() error { return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) }
	cmd.WaitDelay = 2 * time.Second
	out := &boundedBuffer{max: 2048}
	cmd.Stdout = out
	cmd.Stderr = io.Discard
	err := cmd.Run()
	if ctx.Err() != nil {
		return nil, -1, ctx.Err()
	}
	if err != nil {
		var exit *exec.ExitError
		if !errors.As(err, &exit) || exit.ExitCode() < 0 {
			return nil, -1, err
		}
		return out.Bytes(), exit.ExitCode(), nil
	}
	return out.Bytes(), 0, nil
}

func verifyMazalReceipt(raw []byte, dir, digest string, exit int) (mazalResult, error) {
	bad := errors.New("invalid Mazal receipt")
	var result mazalResult
	var r mazalReceipt
	d := json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	if d.Decode(&r) != nil || d.Decode(new(any)) != io.EOF || r.Schema != "mazal.result.v1" ||
		r.Backend != "burhan-wasm-isolated-v1" || r.SHA != digest || r.Exit != exit || exit < 0 || exit > 255 ||
		r.Stdout.File != "stdout" || r.Stderr.File != "stderr" || r.Stdout.Bytes < 0 || r.Stderr.Bytes < 0 ||
		r.Stdout.Bytes > maxLogs || r.Stderr.Bytes > maxLogs || r.Stdout.Bytes+r.Stderr.Bytes > maxLogs {
		return result, bad
	}
	read := func(s mazalStream) ([]byte, error) {
		b, err := limitedFile(filepath.Join(dir, s.File), s.Bytes)
		if err != nil || len(b) != s.Bytes || shaBytes(b) != s.SHA {
			return nil, bad
		}
		return b, nil
	}
	var err error
	result.Stdout, err = read(r.Stdout)
	if err != nil {
		return result, err
	}
	result.Stderr, err = read(r.Stderr)
	if err != nil {
		return result, err
	}
	copied, err := limitedFile(filepath.Join(dir, "module.wasm"), maxModule)
	if err != nil || shaBytes(copied) != digest {
		return result, bad
	}
	result.Receipt = raw
	return result, nil
}

func mazalAvailable(root string) bool {
	return root != "" && filepath.IsAbs(root) && pinnedExecutable(filepath.Join(root, "معزل"), mazalHash) == nil
}

func runMazal(root string, module []byte, dataArgs ...string) (mazalResult, error) {
	var result mazalResult
	if len(dataArgs) > 3 {
		return result, errors.New("invalid application data")
	}
	for _, arg := range dataArgs {
		if !safeArg(arg, 4096) {
			return result, errors.New("invalid application data")
		}
	}
	if !mazalAvailable(root) || len(module) < 8 || len(module) > maxModule || !bytes.Equal(module[:8], []byte{0, 97, 115, 109, 1, 0, 0, 0}) {
		return result, errors.New("invalid provider or Wasm")
	}
	// Only this trusted host creates the private input and a previously nonexistent audit directory.
	parent, err := os.MkdirTemp("/tmp", "studio-mazal-")
	if err != nil {
		return result, err
	}
	defer os.RemoveAll(parent)
	path := filepath.Join(parent, "program.wasm")
	audit := filepath.Join(parent, "audit")
	if err = os.WriteFile(path, module, 0600); err != nil {
		return result, err
	}
	digest := shaBytes(module)
	exe := filepath.Join(root, "معزل")
	// Do not tie supervision to browser disconnection: a disconnected
	// requester does not imply that the native workload has been cancelled.
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
	args := append([]string{"run", filepath.Join(root, "مزود"), digest, path, audit}, dataArgs...)
	out, exit, err := mazalCommand(ctx, exe, args...)
	cancel()
	if err != nil {
		return result, err
	}
	raw, err := limitedFile(filepath.Join(audit, "result.json"), 2048)
	if err != nil || !bytes.Equal(raw, out) {
		return result, errors.New("missing or mismatched Mazal output")
	}
	ctx, cancel = context.WithTimeout(context.Background(), 5*time.Second)
	verified, status, err := mazalCommand(ctx, exe, "verify", digest, audit)
	cancel()
	if err != nil || status != 0 || !bytes.Equal(verified, raw) {
		return result, errors.New("Mazal verification failed")
	}
	return verifyMazalReceipt(raw, audit, digest, exit)
}

func isolatedHTTP(w http.ResponseWriter, r *http.Request, root string, slot chan struct{}) {
	if !mazalAvailable(root) {
		http.Error(w, "Mazal unavailable", 503)
		return
	}
	if r.Header.Get("Content-Type") != "application/wasm" || r.URL.RawQuery != "" {
		http.Error(w, "Wasm bytes required", 400)
		return
	}
	select {
	case slot <- struct{}{}:
		defer func() { <-slot }()
	default:
		http.Error(w, "isolated runner busy", 429)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxModule)
	defer r.Body.Close()
	module, err := io.ReadAll(r.Body)
	if err != nil || len(module) < 8 || !bytes.Equal(module[:8], []byte{0, 97, 115, 109, 1, 0, 0, 0}) {
		http.Error(w, "invalid or oversized Wasm", 400)
		return
	}
	// The short diagnostic WriteTimeout stays intact for every other route.
	// Reset just this response's deadline after the bounded upload.
	if err = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(60 * time.Second)); err != nil && !errors.Is(err, http.ErrNotSupported) {
		http.Error(w, "cannot set isolated response deadline", 503)
		return
	}
	result, err := runMazal(root, module)
	if err != nil {
		http.Error(w, "isolated host or receipt failed", 502)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(result)
}
