@echo off
cd /d "%~dp0"
where py.exe >nul 2>nul
if errorlevel 1 (
  python Play.py
) else (
  py -3 Play.py
)
if errorlevel 1 pause
