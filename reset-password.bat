@echo off
rem For someone who forgot their password: sets a new one. It also signs that person out everywhere.
cd /d "%~dp0server"
node scripts\reset-password.js
echo.
pause
