@echo off
setlocal
cd /d "%~dp0"
if exist ".runtime\node_modules\.bin\node-red.cmd" set "PATH=%CD%\.runtime\node_modules\.bin;%PATH%"
if not exist .env node -e "require('fs').writeFileSync('.env','PLATE_PASSWORD='+require('crypto').randomBytes(24).toString('hex')+'\n',{flag:'wx'})"
docker compose up -d --wait || goto failed
if not exist node_modules call npm ci || goto failed
if not exist .next\BUILD_ID call npm run build || goto failed
call :launch 1881 "Node-RED" "npm run flow"
call :launch 8768 "YOLOv8n" "start_plate_live.cmd"
call :launch 3101 "NestJS" "npm run api"
call :launch 3100 "GateView" "npm start"
timeout /t 4 >nul
start "" http://127.0.0.1:3100
exit /b
:launch
netstat -ano | findstr /C:"127.0.0.1:%1 " | findstr LISTENING >nul
if errorlevel 1 start "%~2" cmd /k "%~3"
exit /b
:failed
echo Check Docker Desktop and npm.
pause
exit /b 1
