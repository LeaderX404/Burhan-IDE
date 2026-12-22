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
	"time"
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
var feedAddress string
var quietCheckLock sync.Mutex
var resultLock sync.Mutex
var updateResult struct {
	text, link string
	quiet      bool
}

const wmSize = 0x0005
const wmSetFocus = 0x0007
const wmDestroy = 0x0002
const wmCommand = 0x0111
const wmRelease = 0x8001
const idCheck = 1001
const idAbout = 1002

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
func box(textValue string, kind uintptr) uintptr {
	r, _, _ := messageBox.Call(aWindow, uintptr(unsafe.Pointer(wide(textValue))), uintptr(unsafe.Pointer(wide("برهان IDE"))), kind)
	return r
}

func checkUpdate(quiet bool) {
	if feedAddress == "" {
		if !quiet {
			box("لم يُضبط مصدر تحديث HTTPS. لا ينزّل التطبيق أو يثبّت أي تحديث تلقائيًا.", 0x40)
		}
		return
	}
	if !quietCheckLock.TryLock() {
		return
	}
	go func() {
		defer quietCheckLock.Unlock()
		feed, available, err := checkFeed(context.Background(), feedAddress, nil)
		message := "لا يوجد إصدار أحدث."
		link := ""
		if err != nil {
			message = "تعذّر التحقق من مصدر التحديث الموثوق."
		}
		if available {
			message = "يتوفر الإصدار " + feed.Version + " . فتح صفحة التحميل اختياري، ولا يثبّت شيئًا تلقائيًا."
			link = feed.Download
		}
		if quiet && !available {
			return
		}
		resultLock.Lock()
		updateResult.text, updateResult.link, updateResult.quiet = message, link, quiet
		resultLock.Unlock()
		user.NewProc("PostMessageW").Call(aWindow, wmRelease, 0, 0)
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
		case idAbout:
			box("برهان IDE "+version+"\r\nتطبيق ويندوز بنواة محرر برهان وواجهة WebView2؛ لا يتطلب متصفحًا مفتوحًا.", 0x40)
			return 0
		}
	case wmRelease:
		resultLock.Lock()
		r := updateResult
		resultLock.Unlock()
		if r.link != "" {
			if box(r.text, 0x24) == 6 {
				shell.NewProc("ShellExecuteW").Call(hwnd, uintptr(unsafe.Pointer(wide("open"))), uintptr(unsafe.Pointer(wide(r.link))), 0, 0, 1)
			}
		} else if !r.quiet {
			box(r.text, 0x40)
		}
		return 0
	case wmDestroy:
		user.NewProc("PostQuitMessage").Call(0)
		return 0
	}
	r, _, _ := user.NewProc("DefWindowProcW").Call(hwnd, uintptr(message), wparam, lparam)
	return r
}

var callback = syscall.NewCallback(windowProc)

func run() error {
	runtime.LockOSThread()
	flag.StringVar(&feedAddress, "update-feed", "", "trusted HTTPS JSON feed for optional updates")
	announce := flag.Bool("notify-updates", false, "check the configured feed on launch without downloading or installing")
	flag.Parse()
	if feedAddress != "" {
		if _, err := trustedHTTPS(feedAddress); err != nil {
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
	if *announce && feedAddress != "" {
		go func() { time.Sleep(time.Second); checkUpdate(true) }()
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
