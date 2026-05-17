@echo off
echo.
echo ========================================
echo      Service Management Panel
echo ========================================
echo.

REM Check if Node.js is installed
node --version >nul 2>&1
if errorlevel 1 (
    echo Error: Node.js is not installed
    echo Please install Node.js from https://nodejs.org
    pause
    exit /b 1
)

echo Node.js found.
echo.
echo Installing dependencies...
call npm install

if errorlevel 1 (
    echo Error: Failed to install dependencies
    pause
    exit /b 1
)

echo.
echo Dependencies installed successfully.
echo.
echo Starting Service Management Panel...
echo Panel running at http://localhost:3000
echo.
echo Press Ctrl+C to exit
echo.

call npm start

pause
