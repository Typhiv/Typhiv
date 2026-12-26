; The application was called "Typhive" up to version 0.3.9. Without this, the update would install a second program.
; The old program is removed (never the settings nor the projects), then its shortcuts are made again with the new name:
; during an update, Tauri's installer creates none.
!ifndef OLD_NAME
  !define OLD_NAME "Typhive"
  !define OLD_MAKER "typhive"
!endif
Var OldDir
Var OldDesktop

!macro NSIS_HOOK_PREINSTALL
  StrCpy $OldDesktop 0
  ReadRegStr $OldDir HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${OLD_NAME}" "InstallLocation"
  ${If} $OldDir != ""
    ; Written in quotes in the registry.
    StrCpy $0 $OldDir 1
    ${If} $0 == '"'
      StrCpy $OldDir $OldDir -1 1
    ${EndIf}
    ${If} ${FileExists} "$DESKTOP\${OLD_NAME}.lnk"
      StrCpy $OldDesktop 1
    ${EndIf}
    ${If} ${FileExists} "$OldDir\uninstall.exe"
    ${AndIf} $OldDir != $INSTDIR
      DetailPrint "${OLD_NAME} -> ${PRODUCTNAME}"
      ; "_?=": really waits for the end; in return, uninstall.exe stays and is removed here.
      ExecWait '"$OldDir\uninstall.exe" /S _?=$OldDir' $0
      ${If} $0 == 0
        Delete "$OldDir\uninstall.exe"
        RMDir "$OldDir"
        DeleteRegKey HKCU "Software\${OLD_MAKER}\${OLD_NAME}"
        DeleteRegKey /ifempty HKCU "Software\${OLD_MAKER}"
      ${EndIf}
    ${EndIf}
  ${EndIf}
  ClearErrors
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ${If} $OldDir != ""
    ${IfNot} ${FileExists} "$SMPROGRAMS\${PRODUCTNAME}.lnk"
      CreateShortcut "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
      !insertmacro SetLnkAppUserModelId "$SMPROGRAMS\${PRODUCTNAME}.lnk"
    ${EndIf}
    ${If} $OldDesktop = 1
    ${AndIfNot} ${FileExists} "$DESKTOP\${PRODUCTNAME}.lnk"
      CreateShortcut "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
      !insertmacro SetLnkAppUserModelId "$DESKTOP\${PRODUCTNAME}.lnk"
    ${EndIf}
  ${EndIf}
!macroend
