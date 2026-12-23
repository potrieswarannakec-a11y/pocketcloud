@echo off
title PocketCloud Desktop App

:: Check if PocketCloud server is already running on port 8080
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri 'http://localhost:8080/api/status' -UseBasicParsing -TimeoutSec 1; exit 0 } catch { exit 1 }"
if errorlevel 1 (
  echo Starting PocketCloud Host Server...
  start "PocketCloud Server" /min node "%~dp0server.js"
  timeout /t 2 /nobreak >nul
)

:: Launch as a standalone Windows App window (no tabs or address bar)
where msedge >nul 2>nul
if %errorlevel%==0 (
  start "" msedge --app=http://localhost:8080 --window-size=1180,760
  exit /b 0
)

where chrome >nul 2>nul
if %errorlevel%==0 (
  start "" chrome --app=http://localhost:8080 --window-size=1180,760
  exit /b 0
)

start "" http://localhost:8080
