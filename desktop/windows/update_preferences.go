package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"strings"
)

const settingsLimit = 4096
const settingsURLLimit = 1024

type updatePreferences struct {
	Feed   string `json:"feed"`
	Notify bool   `json:"notify_on_launch"`
}

func validatedPreferences(feed string, notify bool) (updatePreferences, error) {
	feed = strings.TrimSpace(feed)
	if feed == "" {
		if notify {
			return updatePreferences{}, errors.New("أدخل رابط موجز التحديث قبل تفعيل التنبيهات.")
		}
		return updatePreferences{}, nil
	}
	url, err := trustedHTTPS(feed)
	if err != nil || len(feed) > settingsURLLimit || url.RawQuery != "" || url.ForceQuery || strings.Contains(feed, "#") {
		return updatePreferences{}, errors.New("أدخل رابط HTTPS موثوقًا من دون بيانات دخول أو معاملات أو جزء رابط.")
	}
	return updatePreferences{Feed: feed, Notify: notify}, nil
}

func decodePreferences(raw []byte) (updatePreferences, error) {
	var p *updatePreferences
	if len(raw) > settingsLimit {
		return updatePreferences{}, errors.New("update preferences are too large")
	}
	d := json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	if d.Decode(&p) != nil || p == nil || d.Decode(new(any)) != io.EOF {
		return updatePreferences{}, errors.New("invalid update preferences")
	}
	return validatedPreferences(p.Feed, p.Notify)
}
