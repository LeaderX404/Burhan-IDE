; Per-user setup for the existing Windows x64 preview.
Unicode true
ManifestDPIAware true
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetDateSave off
!ifndef APP_VERSION
!define APP_VERSION "0.1.0"
!endif
Name "Burhan IDE ${APP_VERSION} Preview"
OutFile "BurhanIDE-Setup-Windows-x64-${APP_VERSION}-preview.exe"
InstallDir "$LOCALAPPDATA\Programs\BurhanIDE"
VIProductVersion "${APP_VERSION}.0"
VIAddVersionKey /LANG=1033 "ProductName" "Burhan IDE"
VIAddVersionKey /LANG=1033 "CompanyName" "Burhan IDE Project"
VIAddVersionKey /LANG=1033 "FileDescription" "Burhan IDE Windows x64 Preview Setup"
VIAddVersionKey /LANG=1033 "FileVersion" "${APP_VERSION}.0"
VIAddVersionKey /LANG=1033 "ProductVersion" "${APP_VERSION} Preview"
VIAddVersionKey /LANG=1033 "LegalCopyright" "See the bundled license and notices"

!include "MUI2.nsh"
!include "x64.nsh"
!include "WinVer.nsh"
!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\BurhanIDE"

!define MUI_WELCOMEPAGE_TEXT "يثبّت هذا المعالج برهان IDE لحسابك فقط.$\r$\n$\r$\nيحتاج المحرّر إلى Microsoft Edge WebView2 Runtime. لا ينزّل هذا المثبّت مكوّنات أو تحديثات تلقائيًا."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Arabic"

Function .onInit
  ${IfNot} ${IsNativeAMD64}
  ${OrIfNot} ${AtLeastWin10}
    MessageBox MB_OK|MB_ICONSTOP "يتطلب هذا الإصدار Windows 10 أو أحدث على معالج x64."
    SetErrorLevel 1633
    Quit
  ${EndIf}
  SetShellVarContext current
  SetRegView 64
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\BurhanIDE"
FunctionEnd

Section "Burhan IDE"
  SetOutPath "$INSTDIR"
  File "payload\BurhanIDE.exe"
  File "payload\README.md"
  File "payload\LICENSE"
!ifdef CURRENT_NOTICE
  File "payload\NOTICE"
!endif
  File "payload\LICENSING.md"
  File "payload\UPSTREAM"
  SetOutPath "$INSTDIR\licenses"
  File "payload\licenses\Go-BSD.txt"
  File "payload\licenses\Hazm-MIT.txt"
  File "payload\licenses\Marsum-MIT.txt"
  File "payload\licenses\Microsoft-WebView2Loader.txt"
  File "payload\licenses\Nasaq-MIT.txt"
  File "payload\licenses\go-webview2-MIT.txt"
  File "payload\licenses\go-winloader-ISC.txt"
  File "payload\licenses\golang-x-sys-BSD.txt"
  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortCut "$SMPROGRAMS\Burhan IDE.lnk" "$INSTDIR\BurhanIDE.exe"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayName" "Burhan IDE (Preview)"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayVersion" "${APP_VERSION}-preview"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "Publisher" "Burhan IDE Project"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\BurhanIDE.exe"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "UninstallString" '$\"$INSTDIR\Uninstall.exe$\"'
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoRepair" 1
SectionEnd

Function un.onInit
  SetShellVarContext current
  SetRegView 64
  ${If} $INSTDIR != "$LOCALAPPDATA\Programs\BurhanIDE"
    Abort
  ${EndIf}
FunctionEnd

Section "Uninstall"
  ; Do not recurse or delete the user profile, drafts or projects.
  ClearErrors
  Delete "$INSTDIR\BurhanIDE.exe"
  ${If} ${Errors}
    MessageBox MB_OK|MB_ICONSTOP "أغلق برهان IDE ثم أعد محاولة الإزالة."
    SetErrorLevel 1603
    Abort
  ${EndIf}
  Delete "$INSTDIR\README.md"
  Delete "$INSTDIR\LICENSE"
!ifdef CURRENT_NOTICE
  Delete "$INSTDIR\NOTICE"
!endif
  Delete "$INSTDIR\LICENSING.md"
  Delete "$INSTDIR\UPSTREAM"
  Delete "$INSTDIR\licenses\Go-BSD.txt"
  Delete "$INSTDIR\licenses\Hazm-MIT.txt"
  Delete "$INSTDIR\licenses\Marsum-MIT.txt"
  Delete "$INSTDIR\licenses\Microsoft-WebView2Loader.txt"
  Delete "$INSTDIR\licenses\Nasaq-MIT.txt"
  Delete "$INSTDIR\licenses\go-webview2-MIT.txt"
  Delete "$INSTDIR\licenses\go-winloader-ISC.txt"
  Delete "$INSTDIR\licenses\golang-x-sys-BSD.txt"
  RMDir "$INSTDIR\licenses"
  Delete "$SMPROGRAMS\Burhan IDE.lnk"
  DeleteRegKey HKCU "${UNINSTALL_KEY}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
