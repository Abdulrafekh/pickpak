@echo off
REM ===================================================================
REM  PickPak engine launcher. Double-click to start the server.
REM  Optional: drag nothing, or run  start-engine.bat pk-full  to pick a dataset.
REM  Datasets live in data\out\  (pk-major, pk-full, isb-streets, pk-cities)
REM ===================================================================
cd /d "%~dp0"
REM A newer engine saved while the old one was running? Swap it in now.
if exist engine\bin\pickpak-engine-new.exe move /y engine\bin\pickpak-engine-new.exe engine\bin\pickpak-engine.exe >nul
set DATA_DIR=data/out
set DATASET=%1
if "%DATASET%"=="" set DATASET=pk-full
set LAB_DATASET=pk-cities
set PORT=8080
set CORS_ORIGIN=*
REM The website: the story site at /ui/ and the app at /ui/app/
set UI_DIR=web
echo Starting PickPak engine with dataset %DATASET% ...
echo When it says "listening", open http://localhost:8080/ui/ in your browser.
echo Close this window (or press Ctrl+C) to stop the server.
echo.
engine\bin\pickpak-engine.exe
echo.
echo The engine stopped. Read the message above if it was an error.
pause
