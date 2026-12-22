//go:build windows && amd64

package main

import (
	"context"
	_ "embed"
	"flag"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"syscall"
	"unsafe"

	"github.com/jchv/go-webview2/pkg/edge"
	"github.com/jchv/go-webview2/webviewloader"
	"golang.org/x/sys/windows"
)

//go:embed assets/editor.html
var editor []byte

var user = windows.NewLazySystemDLL("user32.dll")
var shell = windows.NewLazySystemDLL("shell32.dll")
var kernel = windows.NewLazySystemDLL("kernel32.dll")
var messageBox = user.NewProc("MessageBoxW")
var edgeView *edge.Chromium
var aWindow uintptr

// Preferences and the current cancellation token belong to the window thread.
var savedPreferences, activePreferences updatePreferences
var updateSequence uintptr
var cancelUpdate context.CancelFunc
var resultLock sync.Mutex
var result struct {
	sequence   uintptr
	text, link string
	quiet      bool
}

const wmSize = 0x0005
const wmSetFocus = 0x0007
const wmDestroy = 0x0002
const wmCommand = 0x0111
const wmRelease = 0x8001
const wmStartupCheck = 0x8002
const idCheck = 1001
const idAbout = 1002
const idUpdateSettings = 1003

type wndclass struct {
	cbSize, style                 uint32
	proc                          uintptr
	clsExtra, wndExtra            int32
	instance, icon, cursor, brush uintptr
	menu, class                   *uint16
	smallIcon                     uintptr
}
type point struct{ x, y int32 }
type msg struct {
	hwnd           uintptr
	message        uint32
	wparam, lparam uintptr
	time           uint32
	pt             point
	private        uint32
}

func wide(s string) *uint16 { return windows.StringToUTF16Ptr(s) }
func ownedBox(owner uintptr, textValue string, kind uintptr) uintptr {
	r, _, _ := messageBox.Call(owner, uintptr(unsafe.Pointer(wide(textValue))), uintptr(unsafe.Pointer(wide("برهان IDE"))), kind|0x00180000)
	return r
}

func box(textValue string, kind uintptr) uintptr { return ownedBox(aWindow, textValue, kind) }

func stopUpdateCheck() {
	if cancelUpdate != nil {
		cancelUpdate()
		cancelUpdate = nil
	}
	resultLock.Lock()
	updateSequence++
	result.text, result.link = "", ""
	resultLock.Unlock()
}

func checkUpdate(quiet bool) {
	address := activePreferences.Feed
	if address == "" {
		if !quiet {
			box("أضف عنوان موجز HTTPS من «إعدادات التحديث». لا ينزّل التطبيق أو يثبّت أي تحديث تلقائيًا.", 0x40)
		}
		return
	}
	if cancelUpdate != nil {
		if quiet {
			return
		}
		// Give an explicit check its own visible result even if a launch check is in flight.
		stopUpdateCheck()
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancelUpdate = cancel
	resultLock.Lock()
	updateSequence++
	sequence := updateSequence
	resultLock.Unlock()
	hwnd := aWindow
	go func() {
		defer cancel()
		feed, available, err := checkFeed(ctx, address, nil)
		message := "لا يوجد إصدار أحدث."
		link := ""
		if err != nil {
			message = "تعذّر التحقق من مصدر التحديث الموثوق."
		}
		if available {
			message = "يتوفر الإصدار " + feed.Version + ". هل تريد فتح صفحة التنزيل؟ لا يثبّت برهان التحديث تلقائيًا."
			link = feed.Download
		}
		resultLock.Lock()
		if sequence != updateSequence {
			resultLock.Unlock()
			return
		}
		result.sequence, result.text, result.link, result.quiet = sequence, message, link, quiet
		resultLock.Unlock()
		user.NewProc("PostMessageW").Call(hwnd, wmRelease, sequence, 0)
	}()
}

func windowProc(hwnd uintptr, message uint32, wparam, lparam uintptr) uintptr {
	switch message {
	case wmSize:
		if edgeView != nil && edgeView.GetController() != nil {
			edgeView.Resize()
		}
		return 0
	case wmSetFocus:
		if edgeView != nil {
			edgeView.Focus()
		}
		return 0
	case wmCommand:
		switch wparam & 0xffff {
		case idCheck:
			checkUpdate(false)
			return 0
		case idUpdateSettings:
			editUpdatePreferences(hwnd)
			return 0
		case idAbout:
			box("برهان IDE "+version+"\r\nتطبيق ويندوز بنواة محرر برهان وواجهة WebView2؛ لا يتطلب متصفحًا مفتوحًا.", 0x40)
			return 0
		}
	case wmStartupCheck:
		if activePreferences.Notify {
			checkUpdate(true)
		}
		return 0
	case wmRelease:
		resultLock.Lock()
		r := result
		current := wparam == updateSequence && wparam == r.sequence
		resultLock.Unlock()
		if !current {
			return 0
		}
		stopUpdateCheck()
		if r.link != "" {
			if box(r.text, 0x24) == 6 {
				shell.NewProc("ShellExecuteW").Call(hwnd, uintptr(unsafe.Pointer(wide("open"))), uintptr(unsafe.Pointer(wide(r.link))), 0, 0, 1)
			}
		} else if !r.quiet {
			box(r.text, 0x40)
		}
		return 0
	case wmDestroy:
		stopUpdateCheck()
		user.NewProc("PostQuitMessage").Call(0)
		return 0
	}
	r, _, _ := user.NewProc("DefWindowProcW").Call(hwnd, uintptr(message), wparam, lparam)
	return r
}

var callback = syscall.NewCallback(windowProc)

func run() error {
	runtime.LockOSThread()
	feed := flag.String("update-feed", "", "session-only trusted HTTPS JSON feed")
	announce := flag.Bool("notify-updates", false, "session-only check at startup without downloading or installing")
	flag.Parse()
	if p, err := loadUpdatePreferences(); err == nil {
		savedPreferences = p
	}
	activePreferences = savedPreferences
	flag.Visit(func(f *flag.Flag) {
		switch f.Name {
		case "update-feed":
			activePreferences = updatePreferences{Feed: *feed}
		}
	})
	flag.Visit(func(f *flag.Flag) {
		if f.Name == "notify-updates" {
			activePreferences.Notify = *announce
		}
	})
	if activePreferences.Feed != "" {
		if _, err := trustedHTTPS(activePreferences.Feed); err != nil {
			return err
		}
	}
	if runtime.GOARCH != "amd64" {
		return fmt.Errorf("هذا البناء مخصص لويندوز x64")
	}
	// Do not load a stray DLL from the Downloads folder or the application's launch directory.
	if ok, _, err := kernel.NewProc("SetDefaultDllDirectories").Call(0x00000800); ok == 0 {
		return fmt.Errorf("لم يكتمل ضبط مسار تحميل مكتبات ويندوز: %v", err)
	}
	for _, key := range []string{
		"WEBVIEW2_BROWSER_EXECUTABLE_FOLDER", "WEBVIEW2_USER_DATA_FOLDER",
		"WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", "WEBVIEW2_RELEASE_CHANNEL_PREFERENCE",
		"WEBVIEW2_CHANNEL_SEARCH_KIND", "WEBVIEW2_RELEASE_CHANNELS",
		"WEBVIEW2_PIPE_FOR_SCRIPT_DEBUGGER",
	} {
		_ = os.Unsetenv(key)
	}
	if v, err := webviewloader.GetInstalledVersion(); err != nil || v == "" {
		return fmt.Errorf("يلزم Microsoft Edge WebView2 Runtime من Microsoft. لا ينزّله برهان تلقائيًا")
	}
	data, err := os.UserCacheDir()
	if err != nil {
		return err
	}
	profile := filepath.Join(data, "BurhanIDE", "WebView2")
	if err := os.MkdirAll(profile, 0700); err != nil {
		return err
	}
	instance, _, _ := kernel.NewProc("GetModuleHandleW").Call(0)
	cursor, _, _ := user.NewProc("LoadCursorW").Call(0, 32512)
	class := windows.StringToUTF16Ptr("BurhanIDE.NativeWindow")
	wc := wndclass{cbSize: uint32(unsafe.Sizeof(wndclass{})), proc: callback, instance: instance, cursor: cursor,
		brush: 6, class: class}
	if v, _, e := user.NewProc("RegisterClassExW").Call(uintptr(unsafe.Pointer(&wc))); v == 0 {
		return fmt.Errorf("RegisterClassExW: %v", e)
	}
	menu, _, _ := user.NewProc("CreateMenu").Call()
	user.NewProc("AppendMenuW").Call(menu, 0, idUpdateSettings, uintptr(unsafe.Pointer(wide("إعدادات التحديث"))))
	user.NewProc("AppendMenuW").Call(menu, 0, idCheck, uintptr(unsafe.Pointer(wide("افحص التحديثات"))))
	user.NewProc("AppendMenuW").Call(menu, 0, idAbout, uintptr(unsafe.Pointer(wide("حول برهان"))))
	aWindow, _, err = user.NewProc("CreateWindowExW").Call(0, uintptr(unsafe.Pointer(class)), uintptr(unsafe.Pointer(wide("Burhan IDE | برهان"))),
		0x00CF0000, 0x80000000, 0x80000000, 1200, 790, 0, menu, instance, 0)
	if aWindow == 0 {
		return fmt.Errorf("CreateWindowExW: %v", err)
	}
	edgeView = edge.NewChromium()
	edgeView.DataPath = profile
	edgeView.SetGlobalPermission(edge.CoreWebView2PermissionStateDeny)
	if !edgeView.Embed(aWindow) || edgeView.GetController() == nil {
		return fmt.Errorf("تعذّر بدء WebView2")
	}
	settings, e := edgeView.GetSettings()
	if e != nil {
		return e
	}
	for _, setting := range []func(bool) error{settings.PutAreHostObjectsAllowed, settings.PutIsWebMessageEnabled, settings.PutAreDevToolsEnabled} {
		if e := setting(false); e != nil {
			return e
		}
	}
	edgeView.WebResourceRequestedCallback = func(request *edge.ICoreWebView2WebResourceRequest, args *edge.ICoreWebView2WebResourceRequestedEventArgs) {
		uri, e := request.GetUri()
		var data []byte
		status := 403
		reason := "Blocked"
		headers := "Content-Type: text/plain\r\n"
		if e == nil && localDocument(uri) {
			data = editor
			status = 200
			reason = "OK"
			headers = appHeaders
		}
		res, e := edgeView.Environment().CreateWebResourceResponse(data, status, reason, headers)
		if e != nil || res == nil || args.PutResponse(res) != nil {
			// Fail closed instead of allowing a request to fall through to the network.
			log.Fatal("WebView2 resource policy could not be applied")
		}
	}
	edgeView.AddWebResourceRequestedFilter("*", edge.COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL)
	edgeView.Resize()
	user.NewProc("ShowWindow").Call(aWindow, 5)
	edgeView.Navigate(appURL)
	if activePreferences.Notify && activePreferences.Feed != "" {
		user.NewProc("PostMessageW").Call(aWindow, wmStartupCheck, 0, 0)
	}
	var event msg
	for {
		n, _, e := user.NewProc("GetMessageW").Call(uintptr(unsafe.Pointer(&event)), 0, 0, 0)
		if int32(n) == -1 {
			return fmt.Errorf("GetMessageW: %v", e)
		}
		if n == 0 {
			break
		}
		user.NewProc("TranslateMessage").Call(uintptr(unsafe.Pointer(&event)))
		user.NewProc("DispatchMessageW").Call(uintptr(unsafe.Pointer(&event)))
	}
	runtime.KeepAlive(wc)
	runtime.KeepAlive(edgeView)
	return nil
}
func main() {
	if err := run(); err != nil {
		box(err.Error(), 0x10)
		os.Exit(1)
	}
}
