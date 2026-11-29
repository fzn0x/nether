# Tries install.ps1 on Windows, as the Release workflow does, on a machine
# without Nether:
#
#   packaging/check-installers.ps1 -Version 0.2.1 -From <folder>
#
# The folder holds the release's Windows setups and their SHA256SUMS.
# install.ps1 installs Nether from it, the install is checked, and
# -Uninstall removes it. On x64, the same runs once more with 0.2.0
# downloaded from GitHub, for the download path. It stops where Nether is
# installed already, so it never replaces or removes someone's own install.

param(
    [Parameter(Mandatory = $true)][string]$Version,
    [Parameter(Mandatory = $true)][string]$From
)

$ErrorActionPreference = 'Stop'

$dir = Join-Path $env:LOCALAPPDATA 'Programs\Nether'
$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\io.github.fzn0x.nether'
$installer = Join-Path $PSScriptRoot 'install.ps1'

function Fail([string]$Message) {
    throw "check-installers: $Message"
}

if ((Test-Path $dir) -or (Test-Path $key)) {
    Fail "Nether is installed on this machine ($dir): check the installer on one without it"
}

# Installs $Want with install.ps1 and the arguments, checks it and
# uninstalls it.
function Test-Installer([string]$Want, [hashtable]$Arguments) {
    & $installer @Arguments
    $entry = Get-ItemProperty -LiteralPath $key -ErrorAction SilentlyContinue
    if (-not $entry -or $entry.DisplayVersion -ne $Want) {
        Fail "Settings > Apps does not list Nether $Want"
    }
    foreach ($file in 'Nether.exe', 'mygo-sqlite3.dll', 'Uninstall.exe') {
        if (-not (Test-Path (Join-Path $dir $file))) {
            Fail "$file is not in $dir"
        }
    }

    & $installer -Uninstall
    # The uninstaller runs from a copy of itself, which may still be at work.
    $deadline = [DateTime]::UtcNow.AddSeconds(60)
    while ((Test-Path $dir) -and [DateTime]::UtcNow -lt $deadline) {
        Start-Sleep -Milliseconds 500
    }
    if ((Test-Path $dir) -or (Test-Path $key)) {
        Fail "-Uninstall left Nether $Want behind"
    }
    Write-Output "check-installers: install.ps1 installed and uninstalled Nether $Want"
}

Test-Installer $Version @{ Version = $Version; From = $From }
# 0.2.0 was the first release of this name, for x64 alone.
$machine = (Get-ItemProperty -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Environment').PROCESSOR_ARCHITECTURE
if ($machine -eq 'AMD64') {
    Test-Installer '0.2.0' @{ Version = '0.2.0' }
}
