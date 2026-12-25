@echo off
rem Tests the program with the real PostgreSQL on this computer. It uses a temporary database that is deleted
rem at the end; your office data is not touched. Safe to run while the office is working.
rem Run it after installing, and again after every update.
title simplePMS self-check

echo === Part 1: business rules, in the server (no database needed) ===
cd /d "%~dp0server"
call npm test --silent
if errorlevel 1 goto failed

echo.
echo === Part 2: logic in the website ===
cd /d "%~dp0web"
call npm test --silent
if errorlevel 1 goto failed

echo.
echo === Part 3: the real database ===
cd /d "%~dp0server"
node selfcheck.js
if errorlevel 1 goto failed
goto done

:failed
echo.
echo SOMETHING FAILED. Take a photo or screenshot of this window and send it to your developer.

:done
echo.
pause
