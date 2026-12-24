@echo off
pushd "%~dp0"
call ..\gradlew.bat %*
set "EXIT_CODE=%ERRORLEVEL%"
popd
exit /b %EXIT_CODE%
