@echo off
chcp 65001 >nul
title ИИ-анализатор профессий — Локальный сервер
cd /d "%~dp0"

if not exist "index.html" goto :no_index

if not exist "server.js" goto :check_python
node --version >nul 2>&1
if %errorlevel%==0 goto :run_node

:check_python
py --version >nul 2>&1
if %errorlevel%==0 (
  set "PY_CMD=py"
  goto :run_python
)
python --version >nul 2>&1
if %errorlevel%==0 (
  set "PY_CMD=python"
  goto :run_python
)
python3 --version >nul 2>&1
if %errorlevel%==0 (
  set "PY_CMD=python3"
  goto :run_python
)
goto :no_runtime

:run_node
echo Запуск локального сервера через Node.js (server.js)...
node server.js
goto :end

:run_python
echo Запуск локального сервера через %PY_CMD%...
start "" "http://localhost:8080"
%PY_CMD% -c "import http.server, socketserver; H=http.server.SimpleHTTPRequestHandler; H.extensions_map.update({'.js':'application/javascript; charset=utf-8','.mjs':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8'}); socketserver.TCPServer.allow_reuse_address=True; s=socketserver.TCPServer(('127.0.0.1',8080),H); print('Сервер запущен: http://localhost:8080 (Ctrl+C для остановки)'); s.serve_forever()"
goto :end

:no_index
echo [Ошибка] Файл index.html не найден рядом со start.bat.
echo Поместите все файлы проекта в одну папку.
goto :end

:no_runtime
echo [Ошибка] На компьютере не найдены Node.js и Python.
echo Установите Node.js (https://nodejs.org) или Python (https://python.org) и запустите start.bat снова.
goto :end

:end
echo.
pause
