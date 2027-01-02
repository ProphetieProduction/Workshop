@echo off
setlocal DisableDelayedExpansion
(goto) 2>nul & "%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0Workshop.ps1" Desinstaller
