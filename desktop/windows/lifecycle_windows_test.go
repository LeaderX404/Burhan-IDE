//go:build windows && amd64

package main

import (
	"context"
	"crypto/sha256"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
	"unsafe"

	"github.com/jchv/go-webview2/webviewloader"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

const uninstallRegistry = `Software\Microsoft\Windows\CurrentVersion\Uninstall\BurhanIDE`

func requireMissingFile(t *testing.T, path string) {
	t.Helper()
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatalf("refusing to modify existing or inaccessible path %q: %v", path, err)
	}
}

func installDigest(t *testing.T, path, want string) {
	t.Helper()
	if !filepath.IsAbs(path) {
		t.Fatal("installer path must be absolute")
	}
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if fmt.Sprintf("%x", sha256.Sum256(b)) != want {
		t.Fatalf("unexpected digest for %s", filepath.Base(path))
	}
}

func runSetup(t *testing.T, path string) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	cmd := exec.CommandContext(ctx, path, "/S")
	if err := cmd.Run(); err != nil {
		t.Fatalf("setup %s failed: %v", filepath.Base(path), err)
	}
}

func installedVersion(t *testing.T, path, want string) {
	t.Helper()
	k, err := registry.OpenKey(registry.CURRENT_USER, uninstallRegistry, registry.QUERY_VALUE|registry.WOW64_64KEY)
	if err != nil {
		t.Fatal(err)
	}
	defer k.Close()
	v, _, err := k.GetStringValue("DisplayVersion")
	if err != nil || v != want {
		t.Fatalf("installed version: %q, %v, want %q", v, err, want)
	}
	loc, _, err := k.GetStringValue("InstallLocation")
	if err != nil || !strings.EqualFold(filepath.Clean(loc), filepath.Clean(path)) {
		t.Fatalf("unexpected installation path %q: %v", loc, err)
	}
}

func nativeVisibleWindow(pid uint32) uintptr {
	var found uintptr
	callback := windows.NewCallback(func(hwnd uintptr, _ uintptr) uintptr {
		var owner uint32
		user.NewProc("GetWindowThreadProcessId").Call(hwnd, uintptr(unsafe.Pointer(&owner)))
		if owner != pid {
			return 1
		}
		visible, _, _ := user.NewProc("IsWindowVisible").Call(hwnd)
		if visible == 0 {
			return 1
		}
		var class [128]uint16
		user.NewProc("GetClassNameW").Call(hwnd, uintptr(unsafe.Pointer(&class[0])), uintptr(len(class)))
		if windows.UTF16ToString(class[:]) == "BurhanIDE.NativeWindow" {
			found = hwnd
			return 0
		}
		return 1
	})
	user.NewProc("EnumWindows").Call(callback, 0)
	return found
}

func launchAndClose(t *testing.T, exe string) {
	t.Helper()
	cmd := exec.Command(exe)
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	done := make(chan error, 1)
	go func() { defer close(done); done <- cmd.Wait() }()
	defer func() {
		_ = cmd.Process.Kill()
		select {
		case <-done:
		case <-time.After(5 * time.Second):
		}
	}()
	deadline := time.Now().Add(45 * time.Second)
	var hwnd uintptr
	for time.Now().Before(deadline) {
		select {
		case err := <-done:
			t.Fatalf("app exited before the native editor appeared: %v", err)
		default:
		}
		hwnd = nativeVisibleWindow(uint32(cmd.Process.Pid))
		if hwnd != 0 {
			break
		}
		time.Sleep(250 * time.Millisecond)
	}
	if hwnd == 0 {
		t.Fatal("native visible editor not found; WebView2 or interactive desktop may be unavailable")
	}
	// The host shows the native editor only after the WebView2 controller is initialized.
	time.Sleep(2 * time.Second)
	select {
	case err := <-done:
		t.Fatalf("editor exited after startup: %v", err)
	default:
	}
	ret, _, _ := user.NewProc("PostMessageW").Call(hwnd, 0x0010, 0, 0) // WM_CLOSE
	if ret == 0 {
		t.Fatal("could not close the editor")
	}
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(30 * time.Second):
		t.Fatal("editor did not close")
	}
}

func TestHostedInstallerLifecycle(t *testing.T) {
	if os.Getenv("BURHAN_TEST_WINDOWS_LIFECYCLE") != "1" {
		t.Skip("opt-in hosted Windows installer test")
	}
	if os.Getenv("GITHUB_ACTIONS") != "true" || os.Getenv("RUNNER_ENVIRONMENT") != "github-hosted" {
		t.Fatal("this test is restricted to a disposable GitHub-hosted runner")
	}
	legacy := os.Getenv("BURHAN_TEST_LEGACY_SETUP")
	current := os.Getenv("BURHAN_TEST_CURRENT_SETUP")
	// Test exact published installer bytes, not a different rebuilt executable.
	installDigest(t, legacy, "81927fd91e1fe2a236e350ccfe3ec6dceb5110eaa4c2439dc2c3c7aba7a20d42")
	installDigest(t, current, "c92276ad8f8773db415120a18e4a43f779863039cbed7daa188f0f1a96595361")

	cache, err := os.UserCacheDir()
	if err != nil {
		t.Fatal(err)
	}
	local := os.Getenv("LOCALAPPDATA")
	if local == "" || !filepath.IsAbs(local) || !strings.EqualFold(cache, local) {
		t.Fatal("unexpected Windows user cache path")
	}
	appDir := filepath.Join(local, "Programs", "BurhanIDE")
	profileRoot := filepath.Join(cache, "BurhanIDE")
	programs, err := windows.KnownFolderPath(windows.FOLDERID_Programs, 0)
	if err != nil {
		t.Fatal(err)
	}
	shortcut := filepath.Join(programs, "Burhan IDE.lnk")
	for _, path := range []string{appDir, profileRoot, shortcut} {
		requireMissingFile(t, path)
	}
	k, err := registry.OpenKey(registry.CURRENT_USER, uninstallRegistry, registry.QUERY_VALUE|registry.WOW64_64KEY)
	if err == nil {
		k.Close()
		t.Fatal("refusing to modify an existing installation")
	}
	if err != registry.ErrNotExist {
		t.Fatalf("cannot establish a clean registry: %v", err)
	}

	runSetup(t, legacy)
	installedVersion(t, appDir, "0.1.2-preview")
	if _, err := os.Stat(shortcut); err != nil {
		t.Fatal(err)
	}
	t.Log("historical installer registered and created its shortcut")
	// A sentinel models existing profile data; this is not a claim that a real
	// WebView2 draft or application state has been tested.
	profile := filepath.Join(profileRoot, "WebView2")
	if err := os.MkdirAll(profile, 0700); err != nil {
		t.Fatal(err)
	}
	sentinel := filepath.Join(profile, "burhan-qualification-sentinel.txt")
	if err := os.WriteFile(sentinel, []byte("preserve me"), 0600); err != nil {
		t.Fatal(err)
	}
	preserved := func() {
		b, err := os.ReadFile(sentinel)
		if err != nil || string(b) != "preserve me" {
			t.Fatalf("profile sentinel changed: %v", err)
		}
	}

	runSetup(t, current)
	installedVersion(t, appDir, "0.2.0-preview")
	if _, err := os.Stat(shortcut); err != nil {
		t.Fatal(err)
	}
	exe := filepath.Join(appDir, "BurhanIDE.exe")
	installDigest(t, exe, "1fd782578990d040f6e1e76297c8997933f3940b8584b159716cdbd2e82f633e")
	if _, err := os.Stat(filepath.Join(appDir, "NOTICE")); err != nil {
		t.Fatal(err)
	}
	preserved()
	t.Log("upgraded to verified r4 and preserved profile sentinel")
	t.Run("native-window", func(t *testing.T) {
		runtimeVersion, err := webviewloader.GetInstalledVersion()
		if err != nil || runtimeVersion == "" {
			if os.Getenv("BURHAN_TEST_WINDOWS_GUI") == "1" { t.Fatalf("required Evergreen WebView2 Runtime unavailable: %v", err) }
			t.Skipf("Evergreen WebView2 Runtime not detected: %v", err)
		}
		t.Logf("Evergreen WebView2 Runtime: %s", runtimeVersion)
		if os.Getenv("BURHAN_TEST_WINDOWS_GUI") != "1" {
			t.Skip("actual GUI launch needs an interactive runner; lifecycle evidence remains separate")
		}
		launchAndClose(t, exe)
		t.Log("native WebView2 host became visible and closed successfully")
	})
	runSetup(t, filepath.Join(appDir, "Uninstall.exe"))
	// NSIS may return before its temporary uninstaller process completes.
	deadline := time.Now().Add(45 * time.Second)
	for time.Now().Before(deadline) {
		_, exeErr := os.Stat(exe)
		_, linkErr := os.Stat(shortcut)
		k, regErr := registry.OpenKey(registry.CURRENT_USER, uninstallRegistry, registry.QUERY_VALUE|registry.WOW64_64KEY)
		if regErr == nil {
			k.Close()
		}
		if os.IsNotExist(exeErr) && os.IsNotExist(linkErr) && regErr == registry.ErrNotExist {
			preserved()
			t.Log("uninstaller removed the app and shortcut/registry entry without deleting profile sentinel")
			return
		}
		time.Sleep(250 * time.Millisecond)
	}
	t.Fatal("uninstall did not remove the executable, shortcut and registry entry")
}
