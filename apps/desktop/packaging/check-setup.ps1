# Tries a Windows setup of Nether, as CI and the Release workflow do:
#
#   packaging/check-setup.ps1 -Setup nether-0.2.1-windows-amd64-setup.exe -Version 0.2.1 `
#     -Portable nether-0.2.1-windows-amd64-portable.zip
#
# It installs Nether silently for the current user and checks its files,
# the Start menu shortcut and the entry in Settings > Apps with this
# version. With -Portable, it checks that the zip's Nether folder holds the
# same files the setup installed. Then it runs the quiet uninstaller and
# checks that everything the setup added is gone. It stops where Nether is
# installed already, so it never replaces or removes someone's own install.

param(
    [Parameter(Mandatory = $true)][string]$Setup,
    [Parameter(Mandatory = $true)][string]$Version,
    [string]$Portable
)

$ErrorActionPreference = 'Stop'

$id = 'io.github.fzn0x.nether'
$dir = Join-Path $env:LOCALAPPDATA 'Programs\Nether'
$exe = Join-Path $dir 'Nether.exe'
$uninstallKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$id"
$startMenu = Join-Path ([Environment]::GetFolderPath('Programs')) 'Nether.lnk'
$desktop = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Nether.lnk'
$files = 'Nether.exe', 'mygo-sqlite3.dll', 'icon.png', 'Uninstall.exe'

function Fail([string]$Message) {
    throw "check-setup: $Message"
}

# Runs a setup or an uninstaller and returns its exit code. -Wait also
# waits for the copy of itself that the uninstaller starts.
function Invoke-Silently([string]$Program) {
    (Start-Process -FilePath $Program -ArgumentList '/S' -Wait -PassThru).ExitCode
}

# The files of a folder, by their path in it, each with its SHA-256.
function Get-Files([string]$Folder) {
    $files = @{}
    $root = (Resolve-Path $Folder).Path.TrimEnd('\') + '\'
    foreach ($file in Get-ChildItem -LiteralPath $Folder -Recurse -File) {
        $files[$file.FullName.Substring($root.Length)] = (Get-FileHash -Algorithm SHA256 -LiteralPath $file.FullName).Hash
    }
    $files
}

if ((Test-Path $dir) -or (Test-Path $uninstallKey)) {
    Fail "Nether is installed on this machine ($dir): check the setup on one without it"
}
$setupPath = (Resolve-Path $Setup).Path

$code = Invoke-Silently $setupPath
if ($code -ne 0) {
    Fail "the setup exited with $code"
}

foreach ($file in $files) {
    if (-not (Test-Path (Join-Path $dir $file))) {
        Fail "$file is not in $dir"
    }
}

$key = Get-Item -LiteralPath $uninstallKey -ErrorAction SilentlyContinue
if (-not $key) {
    Fail "Settings > Apps has no Nether: $uninstallKey is missing"
}
$want = @{
    DisplayName = 'Nether'
    DisplayVersion = $Version
    InstallLocation = $dir
    UninstallString = "`"$dir\Uninstall.exe`""
    QuietUninstallString = "`"$dir\Uninstall.exe`" /S"
}
foreach ($name in $want.Keys) {
    if ($key.GetValue($name) -ne $want[$name]) {
        Fail "$name in $uninstallKey is '$($key.GetValue($name))', not '$($want[$name])'"
    }
}

if (-not (Test-Path $startMenu)) {
    Fail "the Start menu has no Nether: $startMenu is missing"
}
$target = (New-Object -ComObject WScript.Shell).CreateShortcut($startMenu).TargetPath
if ($target -ne $exe) {
    Fail "the Start menu shortcut opens $target, not $exe"
}
if (Test-Path $desktop) {
    Fail "a silent install made a desktop shortcut: $desktop"
}
Write-Output "check-setup: installed Nether $Version into $dir"

if ($Portable) {
    $unpacked = Join-Path ([System.IO.Path]::GetTempPath()) "nether-portable-$([System.Guid]::NewGuid())"
    try {
        Expand-Archive -LiteralPath (Resolve-Path $Portable).Path -DestinationPath $unpacked
        $top = @(Get-ChildItem -LiteralPath $unpacked)
        if ($top.Count -ne 1 -or $top[0].Name -ne 'Nether' -or -not $top[0].PSIsContainer) {
            Fail "the portable zip holds $(($top | ForEach-Object Name) -join ', '), not one Nether folder"
        }
        $zipped = Get-Files (Join-Path $unpacked 'Nether')
        $installed = Get-Files $dir
        $installed.Remove('Uninstall.exe')
        foreach ($name in $installed.Keys) {
            if (-not $zipped.ContainsKey($name)) {
                Fail "the portable zip has no $name, which the setup installs"
            }
            if ($zipped[$name] -ne $installed[$name]) {
                Fail "$name in the portable zip is not the one the setup installs"
            }
        }
        foreach ($name in $zipped.Keys) {
            if (-not $installed.ContainsKey($name)) {
                Fail "the portable zip has $name, which the setup does not install"
            }
        }
        Write-Output "check-setup: the portable zip holds the $($zipped.Count) files the setup installs"
    } finally {
        Remove-Item -Recurse -Force -LiteralPath $unpacked -ErrorAction SilentlyContinue
    }
}

$code = Invoke-Silently (Join-Path $dir 'Uninstall.exe')
if ($code -ne 0) {
    Fail "the uninstaller exited with $code"
}
# The uninstaller runs from a copy in the temporary folder, which may
# still be removing files.
$deadline = [DateTime]::UtcNow.AddSeconds(60)
while ((Test-Path $dir) -and [DateTime]::UtcNow -lt $deadline) {
    Start-Sleep -Milliseconds 500
}
if (Test-Path $dir) {
    Fail "$dir is still there after uninstalling: $((Get-ChildItem $dir).Name -join ', ')"
}
if (Test-Path $uninstallKey) {
    Fail "the uninstaller left $uninstallKey"
}
if (Test-Path $startMenu) {
    Fail "the uninstaller left $startMenu"
}
Write-Output "check-setup: uninstalled Nether, and nothing of it is left"
