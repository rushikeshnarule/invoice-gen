!macro _IG_TERMINATE_AND_WAIT
  Push $R0

  DetailPrint "Closing existing Invoice Gen processes..."
  System::Call 'kernel32::SetEnvironmentVariable(t "IG_INSTDIR", t "$INSTDIR")'

  ; Terminate any running Invoice Gen processes cleanly via PowerShell without spawning cmd/findstr pipes
  nsExec::Exec `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$$ErrorActionPreference='SilentlyContinue'; $$d=$$env:IG_INSTDIR; $$selfPid=$$PID; $$parentPid=(Get-CimInstance -ClassName Win32_Process -Filter \"ProcessId=$$PID\").ParentProcessId; for ($$i=0; $$i -lt 25; $$i++) { $$procs=@(Get-CimInstance -ClassName Win32_Process | Where-Object { $$_.ProcessId -ne $$selfPid -and $$_.ProcessId -ne $$parentPid -and ($$_.Name -ieq 'Invoice Gen.exe' -or $$_.Name -ieq 'Invoice Gen US Edition.exe' -or ($$d -and $$_.ExecutablePath -and $$_.ExecutablePath.StartsWith($$d + '\', [System.StringComparison]::OrdinalIgnoreCase))) }); if ($$procs.Count -eq 0) { break }; foreach ($$p in $$procs) { Stop-Process -Id $$p.ProcessId -Force }; Start-Sleep -Milliseconds 300 }"`
  Pop $R0

  Pop $R0
!macroend

!macro customCheckAppRunning
  !insertmacro _IG_TERMINATE_AND_WAIT
  ; Remove legacy long-path app.asar.unpacked bloat before uninstallOldVersion runs (avoids Win32 MAX_PATH 260 abort Exit 2)
  ${If} "$INSTDIR" != ""
    IfFileExists "$INSTDIR\resources\app.asar.unpacked\*.*" 0 +3
      nsExec::Exec `"$SYSDIR\cmd.exe" /C rd /s /q "\\?\$INSTDIR\resources\app.asar.unpacked" >nul 2>&1`
      Pop $R0
  ${EndIf}
!macroend

!macro customInit
  !insertmacro _IG_TERMINATE_AND_WAIT
!macroend

!macro customUnInit
  !insertmacro _IG_TERMINATE_AND_WAIT
!macroend
