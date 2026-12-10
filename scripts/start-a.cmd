@echo off
rem ------------------------------------------------------------------
rem A desktop app - gsh launcher (entry point).
rem
rem Delegates to start-a.ps1: the decision "is the app already running"
rem must look at the Electron process, not at port 3001. A leftover API
rem keeps the port listening, which used to make this script exit early
rem and the launcher appear dead.
rem
rem Keep this file ASCII-only: cmd default code page mangles non-ASCII.
rem ------------------------------------------------------------------
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "L:\gitpro\A\scripts\start-a.ps1"
exit /b 0
