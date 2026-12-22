package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const version = "0.1.2"
const appURL = "https://burhan-editor.invalid/index.html"
const feedLimit = 16384
const appHeaders = "Content-Type: text/html; charset=utf-8\r\n" +
	"Cache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n" +
	"Content-Security-Policy: default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; worker-src blob:; frame-src 'self' about: blob:; img-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'\r\n"

func localDocument(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && u.Scheme == "https" && u.Host == "burhan-editor.invalid" && u.User == nil &&
		u.EscapedPath() == "/index.html" && u.RawQuery == "" && !u.ForceQuery
}

type Feed struct {
	Schema   string `json:"schema"`
	Version  string `json:"version"`
	Download string `json:"download"`
}

func parseVersion(v string) ([3]int, bool) {
	var out [3]int
	fields := strings.Split(v, ".")
	if len(fields) != len(out) {
		return out, false
	}
	for i, f := range fields {
		if len(f) == 0 || len(f) > 6 || (len(f) > 1 && f[0] == '0') {
			return out, false
		}
		for _, ch := range f {
			if ch < '0' || ch > '9' {
				return out, false
			}
		}
		n, err := strconv.Atoi(f)
		if err != nil {
			return out, false
		}
		out[i] = n
	}
	return out, true
}
func trustedHTTPS(raw string) (*url.URL, error) {
	if len(raw) > 1024 || strings.ContainsAny(raw, "\x00\r\n\t\\ ") {
		return nil, errors.New("عنوان غير صالح")
	}
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Fragment != "" || u.Opaque != "" {
		return nil, errors.New("يلزم عنوان HTTPS موثوق")
	}
	return u, nil
}
func checkFeed(ctx context.Context, address string, transport http.RoundTripper) (Feed, bool, error) {
	var feed Feed
	u, err := trustedHTTPS(address)
	if err != nil {
		return feed, false, err
	}
	client := http.Client{Timeout: 9 * time.Second, Transport: transport, CheckRedirect: func(req *http.Request, via []*http.Request) error { return http.ErrUseLastResponse }}
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return feed, false, err
	}
	request.Header.Set("Accept", "application/json")
	request.Header.Set("Cache-Control", "no-cache")
	response, err := client.Do(request)
	if err != nil {
		return feed, false, err
	}
	defer response.Body.Close()
	if response.StatusCode != 200 {
		return feed, false, fmt.Errorf("HTTP %d", response.StatusCode)
	}
	raw, err := io.ReadAll(io.LimitReader(response.Body, feedLimit+1))
	if err != nil || len(raw) > feedLimit {
		return feed, false, errors.New("حجم موجز التحديث غير صالح")
	}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&feed) != nil || decoder.Decode(new(any)) != io.EOF || feed.Schema != "burhan.desktop.release.v1" {
		return feed, false, errors.New("صيغة موجز التحديث غير صالحة")
	}
	destination, err := trustedHTTPS(feed.Download)
	if err != nil || !strings.EqualFold(destination.Host, u.Host) {
		return feed, false, errors.New("التنزيل ليس من نفس مصدر التحديث")
	}
	this, ok1 := parseVersion(version)
	next, ok2 := parseVersion(feed.Version)
	if !ok1 || !ok2 {
		return feed, false, errors.New("رقم إصدار غير صالح")
	}
	for i, n := range next {
		if n != this[i] {
			return feed, n > this[i], nil
		}
	}
	return feed, false, nil
}
