//go:build windows && amd64

package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"runtime"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

const preferencesKey = "Software\\BurhanIDE"
const preferencesValue = "UpdatePreferencesV1"

func loadUpdatePreferences() (updatePreferences, error) {
	k, err := registry.OpenKey(registry.CURRENT_USER, preferencesKey, registry.QUERY_VALUE)
	if errors.Is(err, registry.ErrNotExist) {
		return updatePreferences{}, nil
	}
	if err != nil {
		return updatePreferences{}, err
	}
	defer k.Close()
	// Keep malformed or unexpectedly large registry values out of the decoder.
	var payload [settingsLimit*2 + 2]byte
	n, kind, err := k.GetValue(preferencesValue, payload[:])
	if errors.Is(err, registry.ErrNotExist) {
		return updatePreferences{}, nil
	}
	if err != nil || kind != registry.SZ || n < 2 || n > len(payload) || n%2 != 0 {
		return updatePreferences{}, errors.New("invalid update preferences value")
	}
	units := make([]uint16, n/2)
	for i := range units {
		units[i] = uint16(payload[i*2]) | uint16(payload[i*2+1])<<8
	}
	if units[len(units)-1] != 0 {
		return updatePreferences{}, errors.New("unterminated update preferences value")
	}
	for _, unit := range units[:len(units)-1] {
		if unit == 0 {
			return updatePreferences{}, errors.New("invalid update preferences value")
		}
	}
	return decodePreferences([]byte(windows.UTF16ToString(units)))
}

func saveUpdatePreferences(p updatePreferences) error {
	confirmed, err := validatedPreferences(p.Feed, p.Notify)
	if err != nil {
		return err
	}
	raw, err := json.Marshal(confirmed)
	if err != nil {
		return err
	}
	if len(raw) > settingsLimit {
		return errors.New("update preferences are too large")
	}
	k, _, err := registry.CreateKey(registry.CURRENT_USER, preferencesKey, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer k.Close()
	return k.SetStringValue(preferencesValue, string(raw))
}

var updateDialogCallback = syscall.NewCallback(updateDialogProc)

func updateDialogProc(hwnd uintptr, message uint32, wparam, _ uintptr) uintptr {
	switch message {
	case 0x0110: // WM_INITDIALOG
		user.NewProc("SetDlgItemTextW").Call(hwnd, dialogFeed, uintptr(unsafe.Pointer(wide(savedPreferences.Feed))))
		user.NewProc("SendDlgItemMessageW").Call(hwnd, dialogFeed, 0x00C5, settingsURLLimit+1, 0) // EM_SETLIMITTEXT
		if savedPreferences.Notify {
			user.NewProc("CheckDlgButton").Call(hwnd, dialogNotify, 1)
		}
		return 1
	case wmCommand:
		switch wparam & 0xffff {
		case 1: // IDOK
			var input [settingsURLLimit + 2]uint16
			user.NewProc("GetDlgItemTextW").Call(hwnd, dialogFeed, uintptr(unsafe.Pointer(&input[0])), uintptr(len(input)))
			checked, _, _ := user.NewProc("IsDlgButtonChecked").Call(hwnd, dialogNotify)
			p, err := validatedPreferences(windows.UTF16ToString(input[:]), checked == 1)
			if err != nil {
				ownedBox(hwnd, err.Error(), 0x30)
				return 1
			}
			if err := saveUpdatePreferences(p); err != nil {
				ownedBox(hwnd, "تعذّر حفظ الإعدادات. لم تتغير تفضيلات التحديث.", 0x30)
				return 1
			}
			savedPreferences, activePreferences = p, p
			user.NewProc("EndDialog").Call(hwnd, 1)
			return 1
		case 2: // IDCANCEL (also Escape and window close)
			user.NewProc("EndDialog").Call(hwnd, 2)
			return 1
		}
	}
	return 0
}

func editUpdatePreferences(owner uintptr) {
	// Editing preferences invalidates any older result before opening the modal window.
	stopUpdateCheck()
	buf := updateDialogTemplate()
	instance, _, _ := kernel.NewProc("GetModuleHandleW").Call(0)
	result, _, err := user.NewProc("DialogBoxIndirectParamW").Call(instance, uintptr(unsafe.Pointer(&buf[0])), owner, updateDialogCallback, 0)
	runtime.KeepAlive(buf)
	if result == ^uintptr(0) || result == 0 {
		ownedBox(owner, fmt.Sprintf("تعذّر فتح إعدادات التحديث: %v", err), 0x30)
	}
}
