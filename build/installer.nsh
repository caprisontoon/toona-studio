; 설치·업데이트·제거할 때 "이 앱이 켜져 있으면 끄기"를 고친 것 (electron-builder 기본 동작 대신 쓴다).
;
; 기본 동작은 PowerShell로 "실행 파일 경로가 설치 폴더 경로로 시작하는 프로세스"를 모두 찾아 끄는데,
; 폴더 이름 뒤에 \ 를 붙이지 않고 비교한다. 그래서 리모컨(...\Programs\TOONA)을 업데이트하면
; 이름이 TOONA로 시작하는 투네이션 스튜디오(...\Programs\ToonationStudio)와 방송 엔진까지 꺼졌다.
; 여기서는 "설치 폴더\" 안에 있는 프로세스만 찾고 끈다. 나머지 순서는 기본 동작과 같다.
; 리모컨 저장소(remote01)의 build/installer.nsh와 같은 내용이다.

!include "getProcessInfo.nsh"
Var pid

!macro TOONA_FIND_PROCESS _FILE _RETURN
  ${if} $IsPowerShellAvailable == 0
    nsExec::Exec `"$PowerShellPath" -NoProfile -NonInteractive -C "if ((Get-CimInstance -ClassName Win32_Process | ? {$$_.Path -and $$_.Path.StartsWith('$INSTDIR\', 'CurrentCultureIgnoreCase')}).Count -gt 0) { exit 0 } else { exit 1 }"`
    Pop ${_RETURN}
  ${else}
    nsExec::Exec `"$CmdPath" /C tasklist /FI "USERNAME eq %USERNAME%" /FI "IMAGENAME eq ${_FILE}" /FO CSV /NH | "$SYSDIR\findstr.exe" /B /I /C:"\"${_FILE}\""`
    Pop ${_RETURN}
  ${endIf}
!macroend

!macro TOONA_KILL_PROCESS _FILE _FORCE
  Push $0
  ${if} ${_FORCE} == 1
    ${if} $IsPowerShellAvailable == 0
      StrCpy $0 "-Force"
    ${else}
      StrCpy $0 "/F"
    ${endIf}
  ${else}
    StrCpy $0 ""
  ${endIf}
  ${if} $IsPowerShellAvailable == 0
    nsExec::Exec `"$PowerShellPath" -NoProfile -NonInteractive -C "Get-CimInstance -ClassName Win32_Process | ? {$$_.Path -and $$_.Path.StartsWith('$INSTDIR\', 'CurrentCultureIgnoreCase')} | % { Stop-Process -Id $$_.ProcessId $0 }"`
  ${else}
    nsExec::Exec `"$CmdPath" /C taskkill $0 /IM "${_FILE}" /FI "PID ne $pid" /FI "USERNAME eq %USERNAME%"`
  ${endIf}
  Pop $0
!macroend

!macro customCheckAppRunning
  !insertmacro IS_POWERSHELL_AVAILABLE
  ${GetProcessInfo} 0 $pid $1 $2 $3 $4
  ${if} $3 != "${APP_EXECUTABLE_FILENAME}"
    ${if} ${isUpdated}
      ; 앱이 스스로 끝날 시간을 준다
      Sleep 300
    ${endIf}

    !insertmacro TOONA_FIND_PROCESS "${APP_EXECUTABLE_FILENAME}" $R0
    ${if} $R0 == 0
      ${if} ${isUpdated}
        Sleep 1000
        Goto toonaStopProcess
      ${endIf}
      MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDOK toonaStopProcess
      Quit

      toonaStopProcess:
      DetailPrint "$(appClosing)"
      !insertmacro TOONA_KILL_PROCESS "${APP_EXECUTABLE_FILENAME}" 0
      Sleep 300
      StrCpy $R1 0

      toonaLoop:
        IntOp $R1 $R1 + 1
        !insertmacro TOONA_FIND_PROCESS "${APP_EXECUTABLE_FILENAME}" $R0
        ${if} $R0 == 0
          Sleep 1000
          !insertmacro TOONA_KILL_PROCESS "${APP_EXECUTABLE_FILENAME}" 1
          !insertmacro TOONA_FIND_PROCESS "${APP_EXECUTABLE_FILENAME}" $R0
          ${if} $R0 == 0
            DetailPrint `Waiting for "${PRODUCT_NAME}" to close.`
            Sleep 2000
          ${else}
            Goto toonaNotRunning
          ${endIf}
        ${else}
          Goto toonaNotRunning
        ${endIf}

        ${if} $R1 > 1
          MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(appCannotBeClosed)" /SD IDCANCEL IDRETRY toonaLoop
          Quit
        ${else}
          Goto toonaLoop
        ${endIf}
      toonaNotRunning:
  ${endIf}
  ${endIf}
!macroend
