@echo off
setlocal
cd /d "%~dp0"
title Illustrate - install

echo.
echo === Illustrate installer ===
echo.

rem 1. Node.js runs the local server. Install it if it is missing.
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js not found. Installing Node.js LTS with winget...
  where winget >nul 2>nul
  if errorlevel 1 (
    echo winget is not available on this PC.
    echo Install Node.js LTS from https://nodejs.org and run install.bat again.
    pause
    exit /b 1
  )
  winget install --id OpenJS.NodeJS.LTS -e --silent --accept-package-agreements --accept-source-agreements
  if errorlevel 1 (
    echo Node.js installation failed. Install it from https://nodejs.org and run install.bat again.
    pause
    exit /b 1
  )
  rem Refresh PATH for this window so node is found straight away.
  set "PATH=%ProgramFiles%\nodejs;%PATH%"
)

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was installed but is not visible yet. Close this window and run install.bat again.
  pause
  exit /b 1
)

for /f "delims=" %%v in ('node -v') do echo Node.js %%v found.

rem 2. Check the files this app needs are present.
if not exist "%~dp0index.html" goto missing
if not exist "%~dp0vendor\paper-full.min.js" goto missing
if not exist "%~dp0server.js" goto missing

echo.
echo Installation complete.
echo Double-click run.bat to start Illustrate, then open http://localhost:3167
echo.
pause
exit /b 0

:missing
echo Some Illustrate files are missing. Extract the whole zip again and run install.bat from that folder.
pause
exit /b 1
