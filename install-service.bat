@echo off
rem ---------------------------------------------------------------------------
rem  Installs Local Media Server as a Windows service using NSSM.
rem  Re-running the script reinstalls the service with fresh settings.
rem
rem  Requirements: Node.js 22.5+, NSSM (winget install NSSM.NSSM or
rem  tools\nssm.exe next to this script), FFmpeg.
rem ---------------------------------------------------------------------------
setlocal EnableExtensions

set "SERVICE_NAME=LocalMediaServer"
set "DISPLAY_NAME=Local Media Server"
set "FIREWALL_RULE=Local Media Server"

set "APP_DIR=%~dp0"
if "%APP_DIR:~-1%"=="\" set "APP_DIR=%APP_DIR:~0,-1%"
set "DATA_DIR=%APP_DIR%\data"
set "LOG_DIR=%DATA_DIR%\logs"

rem --- Administrator rights -------------------------------------------------
net session >nul 2>&1
if errorlevel 1 (
  echo Requesting administrator rights...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

rem --- Locate tools ---------------------------------------------------------
set "NSSM="
if exist "%APP_DIR%\tools\nssm.exe" set "NSSM=%APP_DIR%\tools\nssm.exe"
if not defined NSSM for /f "delims=" %%i in ('where nssm 2^>nul') do if not defined NSSM set "NSSM=%%i"
if not defined NSSM (
  echo [ERROR] NSSM not found.
  echo         Install it with:  winget install NSSM.NSSM
  echo         or put nssm.exe into "%APP_DIR%\tools\".
  goto :fail
)

set "NODE="
for /f "delims=" %%i in ('where node 2^>nul') do if not defined NODE set "NODE=%%i"
if not defined NODE (
  echo [ERROR] node.exe not found in PATH.
  goto :fail
)
for %%i in ("%NODE%") do set "NODE_DIR=%%~dpi"

set "FFMPEG_DIR="
for /f "delims=" %%i in ('where ffmpeg 2^>nul') do if not defined FFMPEG_DIR set "FFMPEG_DIR=%%~dpi"
if not defined FFMPEG_DIR (
  echo [WARNING] ffmpeg not found in PATH. Playback and scanning will not work
  echo           until ffmpeg/ffprobe paths are set in the admin panel.
)

rem The service runs with the machine PATH only, so the ffmpeg and node
rem folders (often per-user, e.g. WinGet) are prepended explicitly.
set "SYS_PATH="
for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "[Environment]::GetEnvironmentVariable('Path','Machine')"`) do set "SYS_PATH=%%p"
set "SERVICE_PATH=%NODE_DIR%;%SYS_PATH%"
if defined FFMPEG_DIR set "SERVICE_PATH=%FFMPEG_DIR%;%SERVICE_PATH%"

echo NSSM:    %NSSM%
echo Node:    %NODE%
echo FFmpeg:  %FFMPEG_DIR%
echo App dir: %APP_DIR%
echo.

rem --- Dependencies and frontend build ------------------------------------
pushd "%APP_DIR%"
if not exist "node_modules" (
  echo Installing npm dependencies...
  call npm install
  if errorlevel 1 ( popd & echo [ERROR] npm install failed. & goto :fail )
)
echo Building web UI...
call npm run build
if errorlevel 1 ( popd & echo [ERROR] npm run build failed. & goto :fail )
popd
if not exist "%LOG_DIR%" mkdir "%LOG_DIR%"

rem --- Remove previous installation -----------------------------------------
sc query %SERVICE_NAME% >nul 2>&1
if errorlevel 1 goto :install
echo Stopping existing service...
"%NSSM%" stop %SERVICE_NAME% >nul 2>&1
call :kill_if_stuck
echo Removing existing service...
"%NSSM%" remove %SERVICE_NAME% confirm >nul 2>&1
call :wait_deleted
if errorlevel 1 (
  echo [ERROR] Old service is still marked for deletion.
  echo         Close services.msc / Event Viewer / Task Manager and run again,
  echo         or reboot Windows.
  goto :fail
)

:install
rem --- Install service ------------------------------------------------------
echo Installing service %SERVICE_NAME%...
"%NSSM%" install %SERVICE_NAME% "%NODE%"
if errorlevel 1 ( echo [ERROR] nssm install failed. & goto :fail )

"%NSSM%" set %SERVICE_NAME% AppParameters "--import tsx server.ts" >nul
"%NSSM%" set %SERVICE_NAME% AppDirectory "%APP_DIR%" >nul
"%NSSM%" set %SERVICE_NAME% AppEnvironmentExtra "NODE_ENV=production" "MEDIA_SERVER_DATA_DIR=%DATA_DIR%" "PATH=%SERVICE_PATH%" >nul
"%NSSM%" set %SERVICE_NAME% DisplayName "%DISPLAY_NAME%" >nul
"%NSSM%" set %SERVICE_NAME% Description "Local media server for Android TV (Node.js, %APP_DIR%)" >nul
"%NSSM%" set %SERVICE_NAME% Start SERVICE_DELAYED_AUTO_START >nul

rem Logs: stdout/stderr go to data\logs\service.log, rotated at service start
rem when larger than 10 MB. Online rotation is off: it can hang NSSM on stop.
"%NSSM%" set %SERVICE_NAME% AppStdout "%LOG_DIR%\service.log" >nul
"%NSSM%" set %SERVICE_NAME% AppStderr "%LOG_DIR%\service.log" >nul
"%NSSM%" set %SERVICE_NAME% AppRotateFiles 1 >nul
"%NSSM%" set %SERVICE_NAME% AppRotateOnline 0 >nul
"%NSSM%" set %SERVICE_NAME% AppRotateBytes 10485760 >nul

rem Graceful stop: Ctrl+C -> SIGINT handler stops FFmpeg and closes the DB
"%NSSM%" set %SERVICE_NAME% AppStopMethodConsole 6000 >nul
"%NSSM%" set %SERVICE_NAME% AppKillProcessTree 1 >nul

rem Restart automatically if the process crashes
"%NSSM%" set %SERVICE_NAME% AppExit Default Restart >nul
"%NSSM%" set %SERVICE_NAME% AppRestartDelay 5000 >nul

rem --- Firewall rule for the server port ------------------------------------
set "PORT=3000"
if exist "%DATA_DIR%\config\server.json" (
  for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "(Get-Content -Raw '%DATA_DIR%\config\server.json' | ConvertFrom-Json).port"`) do set "PORT=%%p"
)
echo Opening TCP port %PORT% in Windows Firewall (private networks)...
netsh advfirewall firewall delete rule name="%FIREWALL_RULE%" >nul 2>&1
netsh advfirewall firewall add rule name="%FIREWALL_RULE%" dir=in action=allow protocol=TCP localport=%PORT% profile=private,domain >nul

rem --- Start ------------------------------------------------------------------
echo Starting service...
"%NSSM%" start %SERVICE_NAME%
if errorlevel 1 (
  echo [ERROR] Service did not start. See "%LOG_DIR%\service.log".
  goto :fail
)

echo.
echo Done. Local Media Server is running as service "%SERVICE_NAME%".
echo   Web UI: http://localhost:%PORT%
echo   Logs:   %LOG_DIR%\service.log
echo   Manage: services.msc  or  nssm start^|stop^|restart %SERVICE_NAME%
echo.
pause
exit /b 0

:fail
echo.
pause
exit /b 1

rem --- Helpers ----------------------------------------------------------------
rem Kills the service host process if it is stuck in STOP_PENDING.
:kill_if_stuck
set "SVC_PID=0"
for /f "tokens=3" %%a in ('sc queryex %SERVICE_NAME% ^| findstr /c:" PID "') do set "SVC_PID=%%a"
if "%SVC_PID%"=="0" exit /b 0
echo Service did not stop in time, terminating process %SVC_PID%...
taskkill /F /T /PID %SVC_PID% >nul 2>&1
exit /b 0

rem Waits up to 30 s until the service is really gone from the SCM.
:wait_deleted
for /l %%i in (1,1,30) do (
  sc query %SERVICE_NAME% >nul 2>&1
  if errorlevel 1 exit /b 0
  timeout /t 1 /nobreak >nul
)
exit /b 1
