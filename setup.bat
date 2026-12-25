@echo off
rem One-time setup. Run it again after every update. It installs everything and builds the website.
rem It needs an internet connection, to download the program parts, and PostgreSQL installed (see SETUP-WINDOWS.md).
title simplePMS setup
set NG_CLI_ANALYTICS=false
set NO_UPDATE_NOTIFIER=1

where node >nul 2>nul
if errorlevel 1 goto nonode
for /f "delims=" %%v in ('node -v') do set NODEVER=%%v
echo Using Node.js %NODEVER%
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit((a>=25||(a===24&&b>=13)||(a===22&&b>=22))?0:1)"
if errorlevel 1 goto oldnode
goto install

:nonode
echo.
echo Node.js is not installed. Install the LTS version from https://nodejs.org
echo Restart the computer, then run setup.bat again.
goto fail

:oldnode
echo.
echo WARNING: the website needs Node.js 22.22 or newer, or 24.13 or newer. You have %NODEVER%.
echo Install the current LTS from https://nodejs.org . If the next steps fail, this is the reason.
echo.

:install
echo.
echo === 1 of 3: installing the server ===
cd /d "%~dp0server"
call npm install --no-audit --no-fund
if errorlevel 1 goto fail
node scripts\init-env.js
if errorlevel 1 goto fail

echo.
echo === Preparing the database (PostgreSQL) ===
node scripts\init-db.js
if errorlevel 1 goto faildb

echo.
echo === 2 of 3: installing the website ===
cd /d "%~dp0web"
call npm install --no-audit --no-fund
if errorlevel 1 goto fail

echo.
echo === 3 of 3: building the website (a minute or two) ===
call npm run build
if errorlevel 1 goto fail

echo.
echo Setup finished.
echo Next: double-click selfcheck.bat, then create-admin.bat (first time only), then start-simplePMS.bat
pause
exit /b 0

:faildb
echo.
echo The database could not be set up. PostgreSQL must be installed and running, and the password in server\.env must be right.
echo Install PostgreSQL from https://www.postgresql.org/download/windows/ (keep port 5432 and remember the password), then run setup.bat again.
goto fail

:fail
echo.
echo Something went wrong. Read the messages above.
pause
exit /b 1
