@echo off
chcp 65001 >nul
setlocal
set "HERE=%~dp0"

where node >nul 2>nul
if not %errorlevel%==0 (
  echo.
  echo 找不到 Node.js，无法打补丁。
  echo 请先安装 Node.js（https://nodejs.org），或在命令行手动执行：node apply.js
  echo.
  pause
  exit /b 1
)

tasklist /fi "imagename eq Grok Bot.exe" | find /i "Grok Bot.exe" >nul
if %errorlevel%==0 (
  echo.
  echo Grok Bot 还在运行。请先从托盘图标右键选「退出 Grok Bot」，再运行本脚本。
  echo.
  pause
  exit /b 1
)

node "%HERE%apply.js" %*
echo.
pause
