@echo off
REM Day-3 check: starts the engine on the full Pakistan graph and measures it.
REM Results go to day3-log.txt
cd /d "%~dp0"
py -u verify\day3_check.py %*
pause
