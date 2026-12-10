@echo off
setlocal
set "PROJECT_DIR=C:\Users\user\Desktop\ABC_project\product_Manage"

where npm.cmd >nul 2>&1
if errorlevel 1 (
    echo [ERROR] npm was not found. Install Node.js or check PATH.
    pause
    exit /b 1
)

if not exist "%PROJECT_DIR%\package.json" (
    echo [ERROR] Project not found: %PROJECT_DIR%
    pause
    exit /b 1
)

if not exist "%PROJECT_DIR%\server\package.json" (
    echo [ERROR] Backend not found: %PROJECT_DIR%\server
    pause
    exit /b 1
)

start "Product Manage - Backend" /D "%PROJECT_DIR%\server" cmd.exe /d /k "npm.cmd start"
start "Product Manage - Frontend" /D "%PROJECT_DIR%" cmd.exe /d /k "npm.cmd start"

endlocal
