@echo off
title Test results
cd /d "%~dp0"
node --version >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Node.js is missing. Install the LTS version from https://nodejs.org
  echo   and start this again.
  echo.
  pause
  exit /b 1
)
node "device-testing\launch.mjs" --view %*
echo.
pause
