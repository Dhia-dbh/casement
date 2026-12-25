; Copyright (C) 2026 Dhia Ben Hamouda
; SPDX-License-Identifier: AGPL-3.0-only
; Installs for the current user only, so it needs no administrator rights.
Unicode true
!include MUI2.nsh
!include x64.nsh
Name "Casement"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\casement"
RequestExecutionLevel user
SetCompressor /SOLID lzma
!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Casement"
!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_FINISHPAGE_RUN ""
!define MUI_FINISHPAGE_RUN_FUNCTION OpenCasement
!define MUI_FINISHPAGE_RUN_TEXT "Open Casement"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Function OpenCasement
  Exec '"$INSTDIR\current\electron.exe" "$INSTDIR\app"'
FunctionEnd

Function .onInit
  ${IfNot} ${RunningX64}
  ${AndIfNot} ${IsNativeARM64}
    MessageBox MB_ICONSTOP "Casement needs a 64-bit version of Windows. Its browser engine is no longer made for 32-bit systems." /SD IDOK
    Abort
  ${EndIf}
FunctionEnd

Section
  ; Files of an engine that is running cannot be replaced, and do not need to be.
  SetOverwrite try
  SetOutPath "$INSTDIR\runtimes\${ENGINE}"
  File /r "${PAYLOAD}/engine/*"
  SetOverwrite on
  RMDir /r "$INSTDIR\app"
  SetOutPath "$INSTDIR\app"
  File /r "${PAYLOAD}/app/*"
  SetOutPath "$INSTDIR"
  ExecWait '"$INSTDIR\runtimes\${ENGINE}\electron.exe" "$INSTDIR\app" --casement-setup' $0
  ${If} $0 != 0
    MessageBox MB_ICONSTOP "Casement's browser engine did not start (code $0)." /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}
  WriteUninstaller "$INSTDIR\uninstall.exe"
  WriteRegStr HKCU "${UNINSTALL_KEY}" DisplayName "Casement"
  WriteRegStr HKCU "${UNINSTALL_KEY}" DisplayVersion "${VERSION}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" Publisher "Dhia Ben Hamouda"
  WriteRegStr HKCU "${UNINSTALL_KEY}" DisplayIcon "$INSTDIR\app\assets\casement.ico"
  WriteRegStr HKCU "${UNINSTALL_KEY}" URLInfoAbout "https://github.com/Dhia-dbh/casement"
  WriteRegStr HKCU "${UNINSTALL_KEY}" UninstallString '"$INSTDIR\uninstall.exe"'
  ; winget and other package managers run this one, and wait for no window.
  WriteRegStr HKCU "${UNINSTALL_KEY}" QuietUninstallString '"$INSTDIR\uninstall.exe" /S'
SectionEnd

; Apps, their logins and saved passwords stay, as on Linux.
Section Uninstall
  ExecWait '"$INSTDIR\current\electron.exe" "$INSTDIR\app" --casement-uninstall' $0
  ${If} $0 != 0
    MessageBox MB_ICONEXCLAMATION "Quit Casement and all its apps first, then try again." /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}
  RMDir "$INSTDIR\current" ; a link: without /r only the link goes
  RMDir /r "$INSTDIR\runtimes"
  RMDir /r "$INSTDIR\app"
  RMDir /r "$INSTDIR\downloads"
  RMDir /r "$INSTDIR\engine-profile"
  Delete "$INSTDIR\running.json"
  Delete "$INSTDIR\runtime.json"
  Delete "$INSTDIR\messaging.json"
  Delete "$INSTDIR\update.lock"
  Delete "$INSTDIR\uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${UNINSTALL_KEY}"
SectionEnd
