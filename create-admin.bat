@echo off
rem Creates an administrator login. Run it once, before the first start. It asks for a name, an email and a password.
cd /d "%~dp0server"
node scripts\create-admin.js
echo.
pause
