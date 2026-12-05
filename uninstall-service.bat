@echo off
rem ---------------------------------------------------------------------------
rem  Stops and removes the Local Media Server Windows service.
rem  Data (data\ folder: database, config, cache) is NOT deleted.
rem ---------------------------------------------------------------------------
setlocal EnableExtensions

set "SERVICE_NAME=LocalMediaServer"
set "FIREWALL_RULE=Local Media Server"

set "APP_DIR=%~dp0"
if "%APP_DIR:~-1%"=="\" set "APP_DIR=%APP_DIR:~0,-1%"

net session >nul 2>&1
if errorlevel 1 (
  echo Requesting administrator rights...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

set "NSSM="
if exist "%APP_DIR%\tools\nssm.exe" set "NSSM=%APP_DIR%\tools\nssm.exe"
if not defined NSSM for /f "delims=" %%i in ('where nssm 2^>nul') do if not defined NSSM set "NSSM=%%i"
if not defined NSSM (
  echo [ERROR] NSSM not found. Install it with: winget install NSSM.NSSM
  goto :end
)

sc query %SERVICE_NAME% >nul 2>&1
if errorlevel 1 (
  echo Service %SERVICE_NAME% is not installed.
  goto :firewall
)
echo Stopping service...
"%NSSM%" stop %SERVICE_NAME% >nul 2>&1
call :kill_if_stuck
echo Removing service...
"%NSSM%" remove %SERVICE_NAME% confirm >nul 2>&1
call :wait_deleted
if errorlevel 1 (
  echo [WARNING] Service is still marked for deletion. Close services.msc /
  echo           Event Viewer / Task Manager, or reboot Windows to finish.
)

:firewall
netsh advfirewall firewall delete rule name="%FIREWALL_RULE%" >nul 2>&1
echo Done. The data folder was left untouched.

:end
echo.
pause
exit /b 0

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
