@echo off
rem Creates the database "simplepms" if it is missing, and the tables in it. Safe to run again. (setup.bat does this too.)
cd /d "%~dp0server"
node scripts\init-db.js
echo.
pause
