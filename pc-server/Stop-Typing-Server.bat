@echo off
title Stop GCC-TBC Typing Server - SURAJ PRAJAPATI
echo Stopping GCC-TBC Typing Server...
taskkill /FI "WINDOWTITLE eq GCC-TBC-TYPING-SERVER-SURAJ*" /T /F >nul 2>nul

for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":3005" ^| findstr "LISTENING"') do (
  taskkill /PID %%a /F >nul 2>nul
)

echo Server stopped (band kar diya gaya hai).
pause
