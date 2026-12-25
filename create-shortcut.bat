@echo off
rem Puts a "simplePMS" shortcut with its own icon on your Desktop. Double-click it to start simplePMS.
rem Run this once (and again if you move the simplePMS folder).
if not exist "%~dp0simplePMS.ico" (
  echo simplePMS.ico is missing. Put it in the same folder as this file.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -Command "$d=[Environment]::GetFolderPath('Desktop'); $s=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $d 'simplePMS.lnk')); $s.TargetPath='%~dp0start-simplePMS.bat'; $s.WorkingDirectory='%~dp0'; $s.IconLocation='%~dp0simplePMS.ico'; $s.Description='Start simplePMS'; $s.Save()"
if errorlevel 1 (
  echo Could not create the shortcut.
) else (
  echo Done. A "simplePMS" shortcut is now on your Desktop.
)
pause
