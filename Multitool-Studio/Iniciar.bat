@echo off
setlocal EnableExtensions EnableDelayedExpansion

REM Multitool Studio - Inicializador Portatil para Windows 11 (64 bits)
set "APP_ROOT=%~dp0"
if "%APP_ROOT:~-1%"=="\" set "APP_ROOT=%APP_ROOT:~0,-1%"
set "MULTITOOL_HOME=%APP_ROOT%"

echo ==================================================
echo   MULTITOOL STUDIO - Inicializador Portatil
echo ==================================================
echo Diretorio base: "%APP_ROOT%"

if not exist "%APP_ROOT%\runtime\data" mkdir "%APP_ROOT%\runtime\data"
if not exist "%APP_ROOT%\runtime\logs" mkdir "%APP_ROOT%\runtime\logs"
if not exist "%APP_ROOT%\runtime\temp" mkdir "%APP_ROOT%\runtime\temp"
if not exist "%APP_ROOT%\output\GIFs" mkdir "%APP_ROOT%\output\GIFs"
if not exist "%APP_ROOT%\output\Videos" mkdir "%APP_ROOT%\output\Videos"
if not exist "%APP_ROOT%\output\Audios" mkdir "%APP_ROOT%\output\Audios"
if not exist "%APP_ROOT%\output\Downloads" mkdir "%APP_ROOT%\output\Downloads"

REM Verificar binarios externos portateis na pasta engine
set "MISSING_ENGINE=0"
if not exist "%APP_ROOT%\engine\ffmpeg.exe" set "MISSING_ENGINE=1"
if not exist "%APP_ROOT%\engine\ffprobe.exe" set "MISSING_ENGINE=1"
if not exist "%APP_ROOT%\engine\yt-dlp.exe" set "MISSING_ENGINE=1"

if "%MISSING_ENGINE%"=="1" (
    echo [AVISO] Alguns executaveis externos nao foram encontrados em "%APP_ROOT%\engine\".
    echo         Consulte o README.md para incluir ffmpeg.exe, ffprobe.exe e yt-dlp.exe.
)

REM 1. Prioridade: executavel PyInstaller empacotado (dist\MultitoolStudio\MultitoolStudio.exe)
if exist "%APP_ROOT%\MultitoolStudio.exe" (
    start "" "%APP_ROOT%\MultitoolStudio.exe"
    exit /b 0
)

if exist "%APP_ROOT%\dist\MultitoolStudio\MultitoolStudio.exe" (
    start "" "%APP_ROOT%\dist\MultitoolStudio\MultitoolStudio.exe"
    exit /b 0
)

REM 2. Python portatil embarcado em runtime\python\python.exe
if exist "%APP_ROOT%\runtime\python\python.exe" (
    "%APP_ROOT%\runtime\python\python.exe" "%APP_ROOT%\app\main.py"
    if errorlevel 1 goto :error
    exit /b 0
)

REM 3. Ambiente virtual local (.venv)
if exist "%APP_ROOT%\.venv\Scripts\python.exe" (
    "%APP_ROOT%\.venv\Scripts\python.exe" "%APP_ROOT%\app\main.py"
    if errorlevel 1 goto :error
    exit /b 0
)

REM 4. Python do sistema (modo desenvolvimento)
where python >nul 2>nul
if %errorlevel%==0 (
    python "%APP_ROOT%\app\main.py"
    if errorlevel 1 goto :error
    exit /b 0
)

echo.
echo [ERRO] Nenhum runtime Python ou executavel empacotado encontrado.
echo        Execute build_portable.ps1 para gerar a versao portatil autonoma.
pause
exit /b 1

:error
echo.
echo [ERRO] O Multitool Studio encerrou com erro. Verifique runtime\logs\app.log.
pause
exit /b 1
