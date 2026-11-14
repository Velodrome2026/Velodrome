@echo off
rem Switch staging or prod on the VM to a release. Wraps deploy.ps1; see docs/operations/deploy.md.
rem   deploy.bat staging v0.1.0 C:\temp\velodrome-v0.1.0.zip   install and switch
rem   deploy.bat prod v0.0.9                                    roll back to a release still on the VM
if "%~2"=="" (
  echo Usage: deploy.bat ^<staging^|prod^> ^<tag^> [release zip]
  exit /b 2
)
if "%~3"=="" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy.ps1" -Environment %1 -Tag %2
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy.ps1" -Environment %1 -Tag %2 -Package "%~3"
)
exit /b %ERRORLEVEL%
