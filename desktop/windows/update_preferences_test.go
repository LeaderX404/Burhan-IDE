package main

import (
	"encoding/binary"
	"encoding/json"
	"strings"
	"testing"
	"unicode/utf16"
)

func TestUpdatePreferences(t *testing.T) {
	const source = "https://updates.example.test/windows.json"
	for _, c := range []struct {
		feed          string
		notify, valid bool
	}{
		{"", false, true},
		{"", true, false},
		{" " + source + " ", true, true},
		{source, false, true},
		{"http://updates.example.test/windows.json", false, false},
		{"https://alice:secret@updates.example.test/windows.json", false, false},
		{source + "?token=secret", false, false},
		{source + "#", false, false},
		{source + "\tbad", false, false},
		{source + strings.Repeat("a", settingsURLLimit), false, false},
	} {
		p, err := validatedPreferences(c.feed, c.notify)
		if (err == nil) != c.valid {
			t.Errorf("validation of %q: %v", c.feed, err)
		}
		if !c.valid {
			continue
		}
		raw, err := json.Marshal(p)
		if err != nil {
			t.Fatal(err)
		}
		got, err := decodePreferences(raw)
		if err != nil || got != (updatePreferences{Feed: strings.TrimSpace(c.feed), Notify: c.notify}) {
			t.Fatalf("round trip: %v %v", got, err)
		}
	}
	for _, raw := range []string{
		"", "null", "{}", "{}{}", "{\"unknown\":true}", "{\"notify_on_launch\":true}",
		strings.Repeat(" ", settingsLimit+1),
	} {
		p, err := decodePreferences([]byte(raw))
		if raw == "{}" {
			if err != nil || p.Feed != "" || p.Notify {
				t.Fatal("empty preferences must be offline")
			}
		} else if err == nil || p != (updatePreferences{}) {
			t.Fatal("invalid preferences accepted")
		}
	}
}

func TestUpdateDialogTemplate(t *testing.T) {
	data := updateDialogTemplate()
	i := 0
	word := func() uint16 {
		v := binary.LittleEndian.Uint16(data[i : i+2])
		i += 2
		return v
	}
	dword := func() uint32 {
		v := binary.LittleEndian.Uint32(data[i : i+4])
		i += 4
		return v
	}
	label := func() string {
		var units []uint16
		for v := word(); v != 0; v = word() {
			units = append(units, v)
		}
		return string(utf16.Decode(units))
	}
	if dword()&0x40 == 0 || dword() != 0 || word() != 6 {
		t.Fatal("bad dialog header")
	}
	_ = word()
	_ = word()
	w, h := word(), word()
	if word() != 0 || word() != 0 || label() != "إعدادات التحديث" || word() != 9 || label() != "Segoe UI" {
		t.Fatal("bad dialog title/font")
	}
	for _, expected := range []struct {
		id, class uint16
		tab       bool
	}{
		{0xffff, 0x82, false}, {dialogFeed, 0x81, true}, {dialogNotify, 0x80, true},
		{0xffff, 0x82, false}, {2, 0x80, true}, {1, 0x80, true},
	} {
		i = (i + 3) &^ 3
		style := dword()
		_ = dword()
		x, y, cw, ch := word(), word(), word(), word()
		id, marker, class := word(), word(), word()
		name := label()
		if id != expected.id || marker != 0xffff || class != expected.class || (style&0x10000 != 0) != expected.tab ||
			cw == 0 || ch == 0 || x+cw > w || y+ch > h || (id != dialogFeed && name == "") || word() != 0 {
			t.Fatalf("bad control %d", id)
		}
	}
	if i != len(data) {
		t.Fatal("dialog has trailing bytes")
	}
}
