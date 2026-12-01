@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

set "PORT=4380"
if not defined DB_PATH set "DB_PATH=%~dp0server\data\db.json"

if exist "%~dp0node.exe" (
  set "NODE=%~dp0node.exe"
) else (
  where node >nul 2>nul
  if errorlevel 1 (
    echo [CodeExam] 未找到 node.exe，也没有在 PATH 中找到 Node.js。
    echo 请使用完整便携包，或先安装 Node.js 20+。
    pause
    exit /b 1
  )
  set "NODE=node"
)

if not exist "%~dp0server\src\index.js" (
  echo [CodeExam] 缺少 server\src\index.js，请重新解压便携包。
  pause
  exit /b 1
)

if not exist "%~dp0web\dist\index.html" (
  echo [CodeExam] 缺少前端构建产物 web\dist。
  echo 开发环境请先运行：pnpm install ^&^& pnpm build
  pause
  exit /b 1
)

echo.
echo   CodeExam 程序机试
echo   学生端 / 监考端
echo   地址：http://127.0.0.1:%PORT%
echo   默认考试码：EXAM2026    默认监考口令：proctor2026
echo   按 Ctrl+C 停止服务。
echo.

start "" powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 2; Start-Process 'http://127.0.0.1:%PORT%/'"
"%NODE%" "%~dp0server\src\index.js"