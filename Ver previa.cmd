@echo off
rem Abre o Mira Fria no navegador (precisa de um servidor local por causa dos modulos JS).
cd /d "%~dp0web"
start "Servidor do Mira Fria (pode fechar depois)" /min python -m http.server 5330 --bind 127.0.0.1
timeout /t 2 /nobreak >nul
start "" http://127.0.0.1:5330/
