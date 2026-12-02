@echo off
setlocal
cd /d "%~dp0"

set "HOST=0.0.0.0"
set "PORT=4380"

echo ============================================
echo  CodeExam - LAN mode
echo ============================================
set "LANIP="
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4"') do if not defined LANIP set "LANIP=%%a"
if defined LANIP set "LANIP=%LANIP: =%"
echo  This PC  : http://127.0.0.1:4380/student
if defined LANIP echo  Students : http://%LANIP%:4380/student
if defined LANIP echo  Proctor  : http://%LANIP%:4380/proctor
echo.
echo  Other computers must be on the same LAN.
echo  If they cannot connect, allow inbound TCP 4380 in Windows Firewall.
echo ============================================
echo.

start "" "%~dp0CodeExam.exe"

