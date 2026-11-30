@echo off
cd /d "%~dp0.."
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0update-from-github.ps1"
exit /b %ERRORLEVEL%
