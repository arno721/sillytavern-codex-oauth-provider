[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [string]$Target,
    [switch]$DryRun,
    [switch]$Force,
    [switch]$NoBuild,
    [switch]$Rollback,
    [switch]$Uninstall,
    [string]$Backup
)

$ErrorActionPreference = 'Stop'

function Select-SillyTavernFolder {
    Add-Type -AssemblyName System.Windows.Forms
    $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
    $dialog.Description = '選擇 SillyTavern 根目錄（其中必須包含 package.json）'
    $dialog.ShowNewFolderButton = $false
    if ($dialog.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK) {
        throw '沒有選擇 SillyTavern 資料夾。'
    }
    return $dialog.SelectedPath
}

try {
    $payloadRoot = if (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'payload\plugins\codex-oauth\scripts\install-into-sillytavern.js')) {
        Join-Path $PSScriptRoot 'payload'
    } else {
        $PSScriptRoot
    }
    $installerScript = Join-Path $payloadRoot 'plugins\codex-oauth\scripts\install-into-sillytavern.js'
    if (-not (Test-Path -LiteralPath $installerScript)) {
        throw "找不到安裝器程式：$installerScript"
    }
    if (-not $Target) {
        $Target = Select-SillyTavernFolder
    }

    $node = (Get-Command node -ErrorAction Stop).Source
    $nodeArguments = @('--target', $Target)
    if ($DryRun) { $nodeArguments += '--dry-run' }
    if ($Force) { $nodeArguments += '--force' }
    if ($NoBuild) { $nodeArguments += '--no-build' }
    if ($Rollback) { $nodeArguments += '--rollback' }
    if ($Uninstall) { $nodeArguments += '--uninstall' }
    if ($Backup) { $nodeArguments += @('--backup', $Backup) }

    Write-Host "Codex OAuth 安裝器：$payloadRoot"
    & $node $installerScript @nodeArguments
    exit $LASTEXITCODE
} catch {
    Write-Error $_
    exit 1
}
