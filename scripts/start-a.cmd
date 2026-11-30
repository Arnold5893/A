@echo off
chcp 65001 >nul
setlocal

rem ---------------------------------------------------------------
rem A desktop launcher - used by the gsh action "A".
rem Pins Node 24 (project requires >=24 <25) before running the
rem dev orchestration, then keeps this window open.
rem ---------------------------------------------------------------

set "PROJECT=L:\gitpro\A"
set "NODE24=C:\Users\hasee\AppData\Roaming\fnm\node-versions\v24.22.3\installation"

if not exist "%PROJECT%\package.json" (
  echo [ERROR] Project not found: %PROJECT%
  pause
  exit /b 1
)

if not exist "%NODE24%\node.exe" (
  echo [ERROR] Node 24 not found: %NODE24%
  echo         Run: fnm install 24
  pause
  exit /b 1
)

set "PATH=%NODE24%;%PATH%"
cd /d "%PROJECT%"

echo ============================================================
echo   A  -  local desktop app
echo ============================================================
for /f "delims=" %%v in ('node -v') do echo   Node: %%v  (required 24.x)
echo   Dir : %PROJECT%
echo.
echo   Steps: database -^> migrations -^> API :3001 -^> Electron
echo   Close the Electron window to stop the API.
echo.

call pnpm dev:desktop

echo.
echo A exited with code %ERRORLEVEL%.
pause
