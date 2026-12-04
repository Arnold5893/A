@echo off
rem ------------------------------------------------------------------
rem A desktop app - gsh launcher (entry point).
rem
rem gsh runs this with CREATE_NO_WINDOW (action has terminal = false),
rem and this script detaches immediately with `start /b`, so no console
rem window is ever created. The real work happens in start-a-run.cmd and
rem writes to %TEMP%\a-dev.log.
rem
rem Keep this file ASCII-only: cmd default code page mangles non-ASCII.
rem ------------------------------------------------------------------
setlocal

set "PROJECT=L:\gitpro\A"
set "NODE24=C:\Users\hasee\AppData\Roaming\fnm\node-versions\v24.22.3\installation"
set "LOG=%TEMP%\a-dev.log"
rem If another (zombie) process still holds the log file, fall back so the
rem launcher never dies just because the log cannot be written.
2>nul (type nul >>"%LOG%") || set "LOG=%TEMP%\a-dev2.log"

if not exist "%PROJECT%\package.json" (
  echo [%date% %time%] ERROR project not found: %PROJECT%>>"%LOG%"
  exit /b 1
)

if not exist "%NODE24%\node.exe" (
  echo [%date% %time%] ERROR node 24 not found: %NODE24%>>"%LOG%"
  exit /b 1
)

rem Already running? Do not start a second stack on the same port.
powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 3001 -State Listen -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }"
if not errorlevel 1 (
  echo [%date% %time%] API already listening on 3001, launch skipped>>"%LOG%"
  exit /b 0
)

echo [%date% %time%] launching A ...>>"%LOG%"
start "" /b "%PROJECT%\scripts\start-a-run.cmd"
exit /b 0
