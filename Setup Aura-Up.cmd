@echo off
rem Double-click to prepare and start Aura-Up (local Supabase stack + app). Safe to run again.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\windows\setup-aura-up.ps1" %*
set AURA_SETUP_EXIT=%ERRORLEVEL%
echo.
pause
exit /b %AURA_SETUP_EXIT%
