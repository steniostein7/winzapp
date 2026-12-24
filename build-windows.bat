@echo off
rem Winzapp - compila o pacote Windows (.zip) em um comando.
rem Pre-requisito: Node.js LTS instalado (https://nodejs.org).
setlocal
cd /d "%~dp0"

echo Instalando dependencias...
call npm install
if errorlevel 1 goto :erro

echo Gerando pacote Windows em dist\ ...
rem No Windows da para embutir icone/metadados no .exe (no Linux, sem wine, nao).
node tools\generate-icon.js
call npx electron-builder --win zip -c.win.signAndEditExecutable=true
if errorlevel 1 goto :erro

echo.
echo Pronto. O zip esta em dist\Winzapp-0.1.0-win-x64.zip
echo Extraia e execute Winzapp.exe. Nao precisa instalar.
pause
exit /b 0

:erro
echo.
echo Algo falhou. Confira a mensagem acima (Node instalado? internet para baixar o Electron?).
pause
exit /b 1
