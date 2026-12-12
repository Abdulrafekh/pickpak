@echo off
REM Runs the engine's unit tests (heap, KD-tree, shortest paths).
cd /d "%~dp0"
engine\bin\pickpak-tests.exe
pause
