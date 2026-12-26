@echo off
chcp 65001 >nul
cd /d "%~dp0"

where python >nul 2>nul
if not errorlevel 1 (
  set "PY_CMD=python"
) else (
  where py >nul 2>nul
  if not errorlevel 1 (
    set "PY_CMD=py -3"
  ) else (
    echo [Side Coder] Python 3.10+ not found. Please install Python and add it to PATH.
    pause
    exit /b 1
  )
)

echo [Side Coder] Starting Hub in background...
%PY_CMD% side_server.py --hub --bg
if errorlevel 1 (
  echo [Side Coder] Failed to start Hub.
  pause
  exit /b 1
)