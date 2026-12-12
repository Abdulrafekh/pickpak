@echo off
REM ===================================================================
REM  Builds the graph files in data\out\ from the OpenStreetMap download.
REM  Needs Python for Windows (python.org) and, once:
REM      pip install osmium numpy scipy networkx
REM ===================================================================
cd /d "%~dp0"
set PBF=data\raw\pakistan-latest.osm.pbf
if not exist "%PBF%" set PBF=pakistan-latest.osm.pbf
if not exist "%PBF%" (
  echo Could not find pakistan-latest.osm.pbf in data\raw\ or in this folder.
  pause
  exit /b 1
)
python data\build.py "%PBF%" --out data\out %*
pause
