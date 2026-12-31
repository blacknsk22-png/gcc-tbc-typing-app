@echo off
title GCC-TBC Typing Online Tunnel - SURAJ PRAJAPATI
cd /d "%~dp0\.."

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js 22+ required. Install from https://nodejs.org/
  pause
  exit /b 1
)

where cloudflared >nul 2>nul
if errorlevel 1 (
  echo [ERROR] cloudflared is not installed on this PC.
  echo Install cloudflared or use Render.com 24/7 hosting via render.yaml!
  pause
  exit /b 1
)

start "GCC-TBC-TYPING-SERVER-SURAJ" cmd /k "node server.js"
timeout /t 2 /nobreak >nul
echo Creating public HTTPS URL from your PC...
cloudflared tunnel --url http://localhost:3005
