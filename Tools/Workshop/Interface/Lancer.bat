@echo off
setlocal
set PORT=48000
cd /d "%~dp0"
curl.exe -s -m 2 http://127.0.0.1:%PORT%/api/ping >nul 2>&1
if %errorlevel%==0 goto ouvrir
powershell -NoProfile -WindowStyle Hidden -Command "Start-Process node -ArgumentList serveur.js -WorkingDirectory '%~dp0' -WindowStyle Hidden"
set N=0
:attendre
timeout /t 1 /nobreak >nul
set /a N+=1
curl.exe -s -m 2 http://127.0.0.1:%PORT%/api/ping >nul 2>&1
if %errorlevel%==0 goto ouvrir
if %N% LSS 15 goto attendre
echo Le serveur ne repond pas. Node.js est-il installe ? (Si le port 48000 etait pris, voir LISEZMOI.md.)
pause
exit /b 1
:ouvrir
start "" http://127.0.0.1:%PORT%
