@echo off
REM ===================================================================
REM  PickPak one-click setup + build
REM   1. finds Python on this computer (even if it is not on PATH)
REM   2. installs the libraries the pipeline needs
REM   3. builds the graph files into data\out\
REM  Everything is logged to build-log.txt in this folder.
REM ===================================================================
cd /d "%~dp0"
set "LOG=%~dp0build-log.txt"
echo PickPak setup and build > "%LOG%"
echo Started %date% %time% >> "%LOG%"

echo [1/3] Looking for Python...
set "PY="
for %%C in (py python python3) do (
  if not defined PY (
    %%C --version >nul 2>&1 && set "PY=%%C"
  )
)
if not defined PY for /d %%D in ("%LOCALAPPDATA%\Programs\Python\Python3*") do if exist "%%D\python.exe" set "PY=%%D\python.exe"
if not defined PY for /d %%D in ("C:\Python3*") do if exist "%%D\python.exe" set "PY=%%D\python.exe"
if not defined PY for /d %%D in ("%ProgramFiles%\Python3*") do if exist "%%D\python.exe" set "PY=%%D\python.exe"
if not defined PY for /d %%D in ("%ProgramFiles(x86)%\Python3*") do if exist "%%D\python.exe" set "PY=%%D\python.exe"
if not defined PY if exist "%USERPROFILE%\anaconda3\python.exe" set "PY=%USERPROFILE%\anaconda3\python.exe"
if not defined PY if exist "%USERPROFILE%\miniconda3\python.exe" set "PY=%USERPROFILE%\miniconda3\python.exe"
if not defined PY (
  echo Python was not found. >> "%LOG%"
  echo STATUS: FAILED - Python not found >> "%LOG%"
  echo Python was not found on this computer. Install it from python.org and run this again.
  pause
  exit /b 1
)
echo Using Python: %PY% >> "%LOG%"
"%PY%" --version >> "%LOG%" 2>&1
"%PY%" -c "import sys; print(sys.executable)" >> "%LOG%" 2>&1

echo [2/3] Installing libraries (osmium, numpy, scipy, networkx)...
echo --- pip install --- >> "%LOG%"
"%PY%" -m pip install --disable-pip-version-check osmium numpy scipy networkx >> "%LOG%" 2>&1
if errorlevel 1 (
  echo STATUS: FAILED - pip install >> "%LOG%"
  echo Installing libraries failed. See build-log.txt
  pause
  exit /b 1
)

set "PBF=data\raw\pakistan-latest.osm.pbf"
if not exist "%PBF%" set "PBF=pakistan-latest.osm.pbf"
if not exist "%PBF%" (
  echo STATUS: FAILED - map file not found >> "%LOG%"
  echo Could not find pakistan-latest.osm.pbf
  pause
  exit /b 1
)

echo [3/3] Building the graph from %PBF% (this takes several minutes)...
echo --- build --- >> "%LOG%"
"%PY%" -u data\build.py "%PBF%" --out data\out %* >> "%LOG%" 2>&1
if errorlevel 1 (
  echo STATUS: FAILED - build >> "%LOG%"
  echo The build failed. See build-log.txt
  pause
  exit /b 1
)
echo Finished %date% %time% >> "%LOG%"
echo STATUS: DONE >> "%LOG%"
echo Done! Graph files are in data\out\
pause
