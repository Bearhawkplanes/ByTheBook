; Changes to the standard installer: putting a new version over an old one.
;
; The standard one recommends uninstalling the old version first, and that uninstall offers to delete the app's
; settings (names, colours, shortcuts, which save folder to use). Here an installed version is simply replaced:
; one question, no uninstall, nothing deleted. Checklists are never touched by the installer either way; they are
; in Documents\ByTheBook\Checklists or the folder picked in Settings.
; A first-time install, /S (silent) and /P (unattended) work as usual.

!define MUI_CUSTOMFUNCTION_GUIINIT ByTheBookStart
Var ReplacingVersion ; the version being replaced, empty for a first-time install

!macro NSIS_HOOK_PREFINISHPAGE
  Function ByTheBookStart
    ${If} $PassiveMode = 1
    ${OrIf} $UpdateMode = 1
      Return
    ${EndIf}
    ReadRegStr $ReplacingVersion SHCTX "${UNINSTKEY}" "DisplayVersion"
    ${If} $ReplacingVersion == ""
      Return
    ${EndIf}
    MessageBox MB_OKCANCEL|MB_ICONINFORMATION "${PRODUCTNAME} $ReplacingVersion is installed. Put version ${VERSION} in its place?$\n$\nYour checklists, pictures, backups and settings stay exactly as they are.$\n$\nIf ${PRODUCTNAME} is open, it will be closed." IDOK replace
    Quit
    replace:
    StrCpy $UpdateMode 1  ; never runs the old version's uninstaller, leaves the shortcuts alone
    StrCpy $PassiveMode 1 ; no more pages, only the progress bar
  FunctionEnd
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ${If} $ReplacingVersion != ""
    MessageBox MB_YESNO|MB_ICONINFORMATION "${PRODUCTNAME} is now version ${VERSION}. Open it?" IDNO stay_closed
    Call RunMainBinary
    stay_closed:
  ${EndIf}
!macroend
