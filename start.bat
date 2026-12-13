@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo   Que Zhen Fang Xian - local demo server
echo ============================================
echo.
where node >nul 2>nul
if %errorlevel%==0 (
  node serve.js 8787
) else (
  echo [warn] Node.js not found, opening index.html directly...
  start "" "index.html"
)
pause
