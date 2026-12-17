@echo off
rem Double-click launcher for the bundled CourierTrack local backend (Windows).
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 18+ is required. Install it from https://nodejs.org/ and try again.
  pause
  exit /b 1
)
node server.mjs
if errorlevel 1 pause
