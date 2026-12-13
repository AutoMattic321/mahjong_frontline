@echo off
chcp 65001 >nul
rem 最省事的打开方式：直接打开单文件版本（不依赖任何外部文件）
cd /d "%~dp0"
if exist "雀阵前线-单文件版.html" (
  start "" "雀阵前线-单文件版.html"
) else (
  start "" "index.html"
)
