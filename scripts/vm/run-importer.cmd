@echo off
rem Runs the TrainingPeaks importer from the live prod release on the VM.
rem   run-importer.cmd daily
rem   run-importer.cmd backfill --until 06:30
rem   run-importer.cmd status
rem Installed as C:\VelodromeApp\importer\run-importer.cmd (see docs/operations/importer.md).
rem The scheduled tasks call this file; the settings are in C:\VelodromeApp\.env.importer.

setlocal
set VELODROME_ENV_FILE=C:\VelodromeApp\.env.importer
set PYTHONPATH=C:\VelodromeApp\prod\current\lib
set PYTHONNOUSERSITE=1
set PYTHONUNBUFFERED=1
cd /d C:\VelodromeApp\importer
C:\VelodromeApp\python313\python.exe -m velodrome.importer %*
exit /b %ERRORLEVEL%
