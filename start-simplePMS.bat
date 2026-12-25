@echo off
rem Starts simplePMS. Keep this window open while the office is working.
title simplePMS (keep this window open)

where node >nul 2>nul
if errorlevel 1 goto nonode
if not exist "%~dp0server\.env" goto nosettings
if not exist "%~dp0web\dist\simplepms-web\browser\index.html" goto noweb

cd /d "%~dp0server"
node src\server.js
echo.
echo The server stopped. Read the messages above.
goto end

:nonode
echo Node.js is not installed. See SETUP-WINDOWS.md.
goto end

:nosettings
echo The settings file server\.env is missing. Run setup.bat first.
goto end

:noweb
echo The website is not built yet. Run setup.bat first.

:end
pause
