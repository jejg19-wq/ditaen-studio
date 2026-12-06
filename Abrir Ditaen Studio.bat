@echo off
rem Abre Ditaen Studio: enciende el programa y lo muestra en el navegador.
cd /d "%~dp0"
start "" /min cmd /c "node servidor.js"
timeout /t 2 /nobreak >nul
start "" "http://localhost:4747"
