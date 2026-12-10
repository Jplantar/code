@echo off
setlocal
cd /d "%~dp0.."
if not exist "logs" mkdir "logs"
set "LOG=logs\server.log"

rem Skip if the server is already listening on port 3000.
powershell -NoProfile -WindowStyle Hidden -Command "try { Get-NetTCPConnection -State Listen -LocalPort 3000 -ErrorAction Stop | Out-Null; exit 0 } catch { exit 1 }" >nul 2>&1
if "%errorlevel%"=="0" (
  >>"%LOG%" echo [%date% %time%] Server already running on port 3000.
  exit /b 0
)

>>"%LOG%" echo [%date% %time%] Starting TVET server...
"C:\Program Files\nodejs\node.exe" server.js >>"%LOG%" 2>&1
