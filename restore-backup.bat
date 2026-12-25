@echo off
rem Puts a backup made by simplePMS (Settings, Backups) back. Close the simplePMS window first.
cd /d "%~dp0server"
node scripts\restore-backup.js
echo.
pause
