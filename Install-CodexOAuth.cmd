@echo off
setlocal EnableExtensions
set "INSTALLER_PS1=%~dp0Install-CodexOAuth.ps1"

if not exist "%INSTALLER_PS1%" (
    echo Codex OAuth installer PowerShell script was not found.
    exit /b 1
)

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%INSTALLER_PS1%" %*
set "INSTALLER_EXIT=%ERRORLEVEL%"

if not "%CODEX_OAUTH_NO_PAUSE%"=="1" pause
exit /b %INSTALLER_EXIT%
