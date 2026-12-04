@echo off
rem ------------------------------------------------------------------
rem A desktop app - actual worker, spawned detached by start-a.cmd.
rem Runs the full dev orchestration: database -> migrations -> API :3001
rem -> Electron. Everything is appended to %TEMP%\a-dev.log so a headless
rem launch can still be diagnosed.
rem ------------------------------------------------------------------
setlocal

set "PROJECT=L:\gitpro\A"
set "NODE24=C:\Users\hasee\AppData\Roaming\fnm\node-versions\v24.22.3\installation"
set "LOG=%TEMP%\a-dev.log"
2>nul (type nul >>"%LOG%") || set "LOG=%TEMP%\a-dev2.log"

set "PATH=%NODE24%;%PATH%"

cd /d "%PROJECT%"

>>"%LOG%" echo ===== start %date% %time% =====
>>"%LOG%" echo Node: %NODE24%
>>"%LOG%" echo Dir : %PROJECT%

call pnpm dev:desktop>>"%LOG%" 2>&1
set "CODE=%ERRORLEVEL%"

>>"%LOG%" echo ----- exit %CODE% at %date% %time% -----
exit /b %CODE%
