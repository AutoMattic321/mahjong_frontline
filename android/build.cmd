@echo off
rem One-click APK build for Mahjong Frontline (ASCII only on purpose).
setlocal
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0build-apk.ps1" %*
set RC=%ERRORLEVEL%
echo.
if not "%RC%"=="0" (
    echo BUILD FAILED with exit code %RC%
) else (
    echo Done. Output: %~dp0dist\
)
pause
exit /b %RC%
