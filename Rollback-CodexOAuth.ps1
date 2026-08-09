[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [string]$Target,
    [string]$Backup
)

$ErrorActionPreference = 'Stop'
$installer = Join-Path $PSScriptRoot 'Install-CodexOAuth.ps1'
if (-not (Test-Path -LiteralPath $installer)) {
    Write-Error "找不到安裝器程式：$installer"
    exit 1
}

$installerArguments = @{ Rollback = $true }
if ($Target) { $installerArguments.Target = $Target }
if ($Backup) { $installerArguments.Backup = $Backup }
& $installer @installerArguments
exit $LASTEXITCODE
