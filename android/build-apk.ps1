# 雀阵前线 · 一键打包 APK（PowerShell 入口）
#
# 这个文件刻意保持纯 ASCII：Windows PowerShell 5.1 会按 GBK 解析无 BOM 的 .ps1，
# 脚本里写中文容易变乱码。真正的构建逻辑和中文输出都在 build-apk.js 里。
#
# 用法：
#   powershell -ExecutionPolicy Bypass -File build-apk.ps1
#   powershell -ExecutionPolicy Bypass -File build-apk.ps1 --source "D:\...\xxx.html"
# 也可以直接双击 build.cmd。

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path

if (-not $env:ANDROID_SDK_ROOT) {
    $env:ANDROID_SDK_ROOT = 'D:\project\.android-sdk'
}
if (-not $env:ANDROID_HOME) {
    $env:ANDROID_HOME = $env:ANDROID_SDK_ROOT
}

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
    Write-Host "ERROR: node not found in PATH" -ForegroundColor Red
    exit 1
}

Set-Location $here
& node (Join-Path $here 'build-apk.js') @args
exit $LASTEXITCODE
