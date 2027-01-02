@echo off
cd /d "%~dp0.."
if exist "%~dp0..\runtime\node.exe" (
  "%~dp0..\runtime\node.exe" "%~dp0index.js" --ui
) else (
  node "%~dp0index.js" --ui
)
if errorlevel 1 pause
