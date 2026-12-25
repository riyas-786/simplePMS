@echo off
rem Saves a copy of the database and of the uploaded photos and documents into the backups folder.
rem It is the same kind of backup as Settings > Backups, and restore-backup.bat can put it back. No extra tools are needed.
rem Run it every night (the nightly backup does this for you while simplePMS is running). Copy the backups folder
rem to a USB drive or cloud drive now and then.
title simplePMS backup
cd /d "%~dp0server"
node scripts\backup.js
if errorlevel 1 goto failed
echo.
pause
exit /b 0

:failed
echo.
echo The backup failed. Read the message above. PostgreSQL must be running.
pause
exit /b 1
