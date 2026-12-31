@echo off
title GCC-TBC Typing Server Launcher - SURAJ PRAJAPATI
cd /d "%~dp0\.."

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js 22+ is not installed on this PC.
  echo Download LTS Node.js from https://nodejs.org/ and install it first.
  pause
  exit /b 1
)

echo Starting GCC-TBC Typing Server (By SURAJ PRAJAPATI)...
start "GCC-TBC-TYPING-SERVER-SURAJ" cmd /k "node server.js"
timeout /t 2 /nobreak >nul
start http://localhost:3005
echo Server started on http://localhost:3005 (Admin: http://localhost:3005/admin)
echo Run Stop-Typing-Server.bat anytime to stop the server.
pause
