@echo off
cd /d "%~dp0"
start "" cmd /c "timeout /t 2 >nul & powershell -NoProfile -Command Start-Process ('http://localhost:' + (Get-Content config.json -Raw | ConvertFrom-Json).port)"
node src\server.ts
pause
