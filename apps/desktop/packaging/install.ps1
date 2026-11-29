# Installs Nether from a release, on Windows, in PowerShell:
#
#   irm https://github.com/fzn0x/nether/releases/latest/download/install.ps1 | iex
#   & ([scriptblock]::Create((irm https://github.com/fzn0x/nether/releases/latest/download/install.ps1))) -Version 0.2.1
#   powershell -File install.ps1 [-Version X.Y.Z] [-From <folder or address>] [-Uninstall]
#
# It downloads the release's setup for this machine, x64 or Arm64, checks
# it against the release's SHA256SUMS, closes a running Nether, and runs
# the setup silently: Nether installs for the current user, with no
# administrator rights, into %LOCALAPPDATA%\Programs\Nether, with a Start
# menu shortcut, and then updates itself, asking first. -Version picks a
# release, by default the one this script came with. -From takes the files
# from a folder or another address instead, as the Release workflow does
# with the files it has just built. -Uninstall runs Nether's uninstaller
# silently; vaults, notes and settings stay. It runs in Windows PowerShell
# 5.1 and PowerShell 7.

param(
    [string]$Version = '',
    [string]$From = '',
    [switch]$Uninstall
)

# Everything runs in a function, so that `irm | iex` leaves no variables
# or preferences behind in the shell it runs in.
function Install-Nether([string]$Version, [string]$From, [switch]$Uninstall) {
    $ErrorActionPreference = 'Stop'
    # Windows PowerShell 5.1 shows a progress bar that slows downloads down.
    $ProgressPreference = 'SilentlyContinue'

    $repo = 'fzn0x/nether'
    $id = 'io.github.fzn0x.nether'
    # The publish job of release.yml writes the release's version here.
    $releaseVersion = '@VERSION@'
    $uninstallKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$id"
    $dir = Join-Path $env:LOCALAPPDATA 'Programs\Nether'

    function Say([string]$Message) {
        Write-Host "install.ps1: $Message"
    }

    function Fail([string]$Message) {
        throw "install.ps1: $Message"
    }

    # Closes the Nether that runs from the install folder, if any: its
    # window first, then the process, once it has had time to save.
    function Close-Nether {
        $exe = Join-Path $dir 'Nether.exe'
        $running = @(Get-Process -Name 'Nether' -ErrorAction SilentlyContinue |
            Where-Object { $_.Path -eq $exe })
        if ($running.Count -eq 0) {
            return
        }
        Say 'closing Nether'
        foreach ($process in $running) {
            [void]$process.CloseMainWindow()
        }
        $deadline = [DateTime]::UtcNow.AddSeconds(10)
        foreach ($process in $running) {
            $left = ($deadline - [DateTime]::UtcNow).TotalMilliseconds
            if ($left -lt 0 -or -not $process.WaitForExit([int]$left)) {
                Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
                $process.WaitForExit(5000) | Out-Null
            }
        }
    }

    if ($Uninstall) {
        $key = Get-ItemProperty -LiteralPath $uninstallKey -ErrorAction SilentlyContinue
        if (-not $key) {
            Say 'Nether is not installed for this user'
            return
        }
        $uninstaller = Join-Path $key.InstallLocation 'Uninstall.exe'
        if (-not (Test-Path -LiteralPath $uninstaller)) {
            Fail "$uninstaller is missing: uninstall Nether from Settings > Apps"
        }
        Close-Nether
        $process = Start-Process -FilePath $uninstaller -ArgumentList '/S' -Wait -PassThru
        if ($process.ExitCode -ne 0) {
            Fail "the uninstaller exited with $($process.ExitCode)"
        }
        Say 'uninstalled Nether; your vaults and settings stay'
        return
    }

    $Version = $Version.TrimStart('v')
    if (-not $Version -and -not $releaseVersion.StartsWith('@')) {
        $Version = $releaseVersion
    }
    if ($Version -and $Version -notmatch '^\d+\.\d+\.\d+$') {
        Fail "-Version takes a version such as 0.2.1, not $Version"
    }
    # The machine's own architecture, which an x64 PowerShell on Arm64
    # Windows does not report as its own.
    $machine = (Get-ItemProperty -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Environment').PROCESSOR_ARCHITECTURE
    switch ($machine) {
        'AMD64' { $arch = 'amd64' }
        'ARM64' { $arch = 'arm64' }
        default { Fail "Nether has no build for $machine" }
    }
    if ($From) {
        $base = $From.TrimEnd('/', '\')
    } elseif ($Version) {
        $base = "https://github.com/$repo/releases/download/v$Version"
    } else {
        $base = "https://github.com/$repo/releases/latest/download"
    }
    $remote = $base -match '^https?://'

    $work = Join-Path ([System.IO.Path]::GetTempPath()) "nether-install-$([System.Guid]::NewGuid())"
    New-Item -ItemType Directory -Path $work | Out-Null
    try {
        # Copies the release's file NAME into the work folder.
        function Get-ReleaseFile([string]$Name) {
            $dest = Join-Path $work $Name
            if ($remote) {
                try {
                    Invoke-WebRequest -UseBasicParsing -Uri "$base/$Name" -OutFile $dest
                } catch {
                    Fail "cannot download $base/$Name`: $($_.Exception.Message)"
                }
            } else {
                $source = Join-Path $base $Name
                if (-not (Test-Path -LiteralPath $source)) {
                    Fail "$base has no $Name"
                }
                Copy-Item -LiteralPath $source $dest
            }
            $dest
        }

        # A name follows its sum after two spaces, or after " *" where
        # sha256sum read the file in binary mode.
        $sums = Get-Content -LiteralPath (Get-ReleaseFile 'SHA256SUMS')
        if ($Version) {
            $match = [regex]::Escape($Version)
        } else {
            $match = '\d+\.\d+\.\d+'
        }
        $pattern = '^([0-9a-f]{64}) [ *](nether-(' + $match + ')-windows-' + $arch + '-setup\.exe)$'
        $line = $sums | Where-Object { $_ -match $pattern } | Select-Object -First 1
        if (-not $line) {
            Fail "the release$(if ($Version) { " $Version" }) has no Windows setup for $arch"
        }
        $found = [regex]::Match($line, $pattern)
        $want = $found.Groups[1].Value
        $name = $found.Groups[2].Value
        $v = $found.Groups[3].Value

        $setup = Get-ReleaseFile $name
        $got = (Get-FileHash -Algorithm SHA256 -LiteralPath $setup).Hash
        if ($got -ne $want) {
            Fail "$name does not match the release's SHA256SUMS: it was damaged or changed on the way"
        }

        Close-Nether
        Say "installing Nether $v"
        $process = Start-Process -FilePath $setup -ArgumentList '/S' -Wait -PassThru
        if ($process.ExitCode -ne 0) {
            Fail "the setup exited with $($process.ExitCode)"
        }
        $key = Get-ItemProperty -LiteralPath $uninstallKey -ErrorAction SilentlyContinue
        if (-not $key -or $key.DisplayVersion -ne $v) {
            Fail "the setup ended, but Settings > Apps does not list Nether $v"
        }
        Say "installed Nether $v in $($key.InstallLocation): open it from the Start menu"
    } finally {
        Remove-Item -Recurse -Force -LiteralPath $work -ErrorAction SilentlyContinue
    }
}

Install-Nether -Version $Version -From $From -Uninstall:$Uninstall
