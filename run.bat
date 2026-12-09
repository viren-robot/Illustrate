@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Run install.bat first.
  pause
  exit /b 1
)

echo Starting Illustrate on http://localhost:3167 ...
start "" http://localhost:3167
node server.js
pause
