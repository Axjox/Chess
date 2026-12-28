@echo off
rem Telecharge la derniere version si besoin, puis ouvre l'outil.
rem Aucun droit administrateur : tout reste dans votre dossier utilisateur.
setlocal
set "DIR=%LOCALAPPDATA%\EchecsCoach"
set "URL=https://raw.githubusercontent.com/Axjox/Chess/HEAD"
if not exist "%DIR%" mkdir "%DIR%"
echo Recherche d'une mise a jour...
curl -fsSL --connect-timeout 8 -o "%DIR%\version.new" "%URL%/version.json"
if errorlevel 1 goto open
if not exist "%DIR%\echecs.html" goto download
fc /b "%DIR%\version.new" "%DIR%\version.json" >nul 2>&1
if not errorlevel 1 goto open
:download
echo Telechargement de la derniere version...
curl -fsSL -o "%DIR%\echecs.new" "%URL%/echecs.html"
if errorlevel 1 goto open
move /y "%DIR%\echecs.new" "%DIR%\echecs.html" >nul
move /y "%DIR%\version.new" "%DIR%\version.json" >nul
:open
if exist "%DIR%\echecs.html" (
  start "" "%DIR%\echecs.html"
) else (
  echo Telechargement impossible. Verifiez la connexion, ou telechargez echecs.html depuis GitHub.
  pause
)
