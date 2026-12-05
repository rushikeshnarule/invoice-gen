!macro _IG_TERMINATE_AND_WAIT
  Push $R0
  Push $R1
  Push $R2

  DetailPrint "Closing existing Invoice Gen processes..."
  System::Call 'kernel32::SetEnvironmentVariable(t "IG_INSTDIR", t "$INSTDIR")'

  ; Force-terminate known executables and process trees
  nsExec::Exec `"$SYSDIR\cmd.exe" /C taskkill /f /t /im "Invoice Gen.exe" >nul 2>&1`
  Pop $R0
  nsExec::Exec `"$SYSDIR\cmd.exe" /C taskkill /f /t /im "Invoice Gen US Edition.exe" >nul 2>&1`
  Pop $R0

  ; Force-terminate any process whose executable lives inside $INSTDIR (excluding this installer/uninstaller)
  ${If} "$INSTDIR" != ""
    nsExec::Exec `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$$d = $$env:IG_INSTDIR; if ($$d) { $$p = (Get-CimInstance -ClassName Win32_Process -Filter \"ProcessId=$$PID\" -ErrorAction SilentlyContinue).ParentProcessId; Get-CimInstance -ClassName Win32_Process -ErrorAction SilentlyContinue | Where-Object { $$_.ProcessId -ne $$p -and $$_.Path -and $$_.Path.StartsWith($$d, [System.StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue } }"`
    Pop $R0
  ${EndIf}

  ; Poll up to 15 iterations (500ms each) until zero matching processes remain
  ${For} $R1 1 15
    StrCpy $R2 0

    nsExec::Exec `"$SYSDIR\cmd.exe" /C tasklist /FI "IMAGENAME eq Invoice Gen.exe" /FO CSV /NH | "$SYSDIR\findstr.exe" /B /I /C:"\"Invoice Gen.exe\"" >nul 2>&1`
    Pop $R0
    ${If} $R0 == 0
      StrCpy $R2 1
    ${EndIf}

    nsExec::Exec `"$SYSDIR\cmd.exe" /C tasklist /FI "IMAGENAME eq Invoice Gen US Edition.exe" /FO CSV /NH | "$SYSDIR\findstr.exe" /B /I /C:"\"Invoice Gen US Edition.exe\"" >nul 2>&1`
    Pop $R0
    ${If} $R0 == 0
      StrCpy $R2 1
    ${EndIf}

    ${If} "$INSTDIR" != ""
      nsExec::Exec `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$$d = $$env:IG_INSTDIR; if ($$d) { $$p = (Get-CimInstance -ClassName Win32_Process -Filter \"ProcessId=$$PID\" -ErrorAction SilentlyContinue).ParentProcessId; if (@(Get-CimInstance -ClassName Win32_Process -ErrorAction SilentlyContinue | Where-Object { $$_.ProcessId -ne $$p -and $$_.Path -and $$_.Path.StartsWith($$d, [System.StringComparison]::OrdinalIgnoreCase) }).Count -gt 0) { exit 0 } else { exit 1 } } else { exit 1 }"`
      Pop $R0
      ${If} $R0 == 0
        StrCpy $R2 1
      ${EndIf}
    ${EndIf}

    ${If} $R2 == 0
      ${ExitFor}
    ${EndIf}

    nsExec::Exec `"$SYSDIR\cmd.exe" /C taskkill /f /t /im "Invoice Gen.exe" >nul 2>&1`
    Pop $R0
    nsExec::Exec `"$SYSDIR\cmd.exe" /C taskkill /f /t /im "Invoice Gen US Edition.exe" >nul 2>&1`
    Pop $R0
    ${If} "$INSTDIR" != ""
      nsExec::Exec `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$$d = $$env:IG_INSTDIR; if ($$d) { $$p = (Get-CimInstance -ClassName Win32_Process -Filter \"ProcessId=$$PID\" -ErrorAction SilentlyContinue).ParentProcessId; Get-CimInstance -ClassName Win32_Process -ErrorAction SilentlyContinue | Where-Object { $$_.ProcessId -ne $$p -and $$_.Path -and $$_.Path.StartsWith($$d, [System.StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue } }"`
      Pop $R0
    ${EndIf}
    Sleep 500
  ${Next}

  Pop $R2
  Pop $R1
  Pop $R0
!macroend

!macro customCheckAppRunning
  !insertmacro _IG_TERMINATE_AND_WAIT
!macroend

!macro customInit
  !insertmacro _IG_TERMINATE_AND_WAIT
!macroend

!macro customUnInit
  !insertmacro _IG_TERMINATE_AND_WAIT
!macroend
