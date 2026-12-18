@echo off
setlocal
cd /d "%~dp0"
node -v || goto failed
docker info >nul || goto failed
if not exist ".venv\Scripts\python.exe" (
    py -3.11 -m venv .venv || goto failed
)
".venv\Scripts\python.exe" -m pip install -r ai\requirements-live.txt || goto failed
".venv\Scripts\python.exe" -m unittest discover -s ai || goto failed
call npm ci || goto failed
if not exist ".runtime\node_modules\.bin\node-red.cmd" (
    call npm install --prefix .runtime --no-save node-red@5.0.9 || goto failed
)
call npm run build || goto failed
call start-gate.cmd
exit /b
:failed
echo Setup failed. See README.md and the error above.
pause
exit /b 1
