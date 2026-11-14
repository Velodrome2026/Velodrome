<#
.SYNOPSIS
  Install a Velodrome release on the VM and switch staging or prod to it. Rolls back if checks fail.

.DESCRIPTION
  Runs on the VM, called by the GitHub runner (.github/workflows/release.yml) or by hand through
  deploy.bat. Works in Windows PowerShell 5.1. See docs/operations/deploy.md.

  1. Unpack the release zip into C:\VelodromeApp\<env>\releases\<tag>\. If that folder already exists
     (a rollback, or the same tag again), skip to step 3.
  2. Install the package and its libraries from the wheels in the zip into <release>\lib (no
     internet needed, and staging and prod get exactly the same files). The service runs Python
     from C:\VelodromeApp\python313 with PYTHONPATH=current\lib: one process, no venv launcher.
  3. Check the database connection with that environment's settings file. On failure stop here;
     the running version is not touched.
  4. Stop the service, point C:\VelodromeApp\<env>\current at the release, start the service.
  5. Smoke checks for up to 60 s: /api/health says ok, /api/seasons answers, / returns the web app.
     On failure switch current back to the previous release, restart, and exit with an error.
  6. Add a line to C:\VelodromeApp\<env>\deployed.log and keep the newest 5 releases.

  Examples (on the VM):
    .\scripts\deploy.ps1 -Env staging -Tag v0.1.0 -Package C:\temp\velodrome-v0.1.0.zip
    .\scripts\deploy.ps1 -Env prod -Tag v0.0.9          # roll back to a release already on the VM

.PARAMETER Environment
  staging or prod (short form: -Env).
.PARAMETER Tag
  The release tag, e.g. v0.1.0. Also the release folder name.
.PARAMETER Package
  The release zip. Not needed when releases\<tag>\ already exists on the VM.
.PARAMETER Root
  Base folder. Default C:\VelodromeApp.
.PARAMETER Python
  Python 3.13 that runs the releases. Default: VELODROME_PYTHON, else C:\VelodromeApp\python313\python.exe.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][Alias('Env')][ValidateSet('staging', 'prod')][string]$Environment,
    [Parameter(Mandatory)][ValidatePattern('^v\d+\.\d+\.\d+([-.][0-9A-Za-z.]+)?$')][string]$Tag,
    [string]$Package,
    [string]$Root = 'C:\VelodromeApp',
    [string]$Python = $(if ($env:VELODROME_PYTHON) { $env:VELODROME_PYTHON } else { 'C:\VelodromeApp\python313\python.exe' })
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$Port = @{ staging = 8001; prod = 8000 }[$Environment]
$Service = "velodrome-api-$Environment"
$EnvDir = Join-Path $Root $Environment
$Releases = Join-Path $EnvDir 'releases'
$Release = Join-Path $Releases $Tag
$Current = Join-Path $EnvDir 'current'
$EnvFile = Join-Path $Root ".env.$Environment"
$Log = Join-Path $EnvDir 'deployed.log'
$Lock = Join-Path $EnvDir 'deploy.lock'
$KeepReleases = 5
$Base = "http://127.0.0.1:$Port"

function Step([string]$Text) { Write-Host "==> $Text" }

# Native programs report failure through the exit code, not as PowerShell errors.
function Invoke-Native([string]$What, [scriptblock]$Command) {
    $ErrorActionPreference = 'Continue'
    & $Command
    if ($LASTEXITCODE -ne 0) { throw "$What failed (exit code $LASTEXITCODE)." }
}

# Release folder that current points to, or $null.
function Get-CurrentRelease {
    if (-not (Test-Path $Current)) { return $null }
    $target = (Get-Item $Current).Target
    if ($target) { return @($target)[0] }
    return $null
}

# Point current at a release folder. A junction needs no admin rights. rmdir removes only the
# link; Remove-Item on a junction can delete the files it points to in PowerShell 5.1.
function Set-CurrentRelease([string]$Folder) {
    if (Test-Path $Current) { cmd /c rmdir "$Current" | Out-Null }
    New-Item -ItemType Junction -Path $Current -Target $Folder | Out-Null
}

# Stop the service and wait until it has stopped and the port is free. Windows may report a
# failed stop while the service is in fact ending, so the result is checked, not the report.
function Stop-Api {
    try { Stop-Service -Name $Service -ErrorAction Stop }
    catch { Step "Stop reported a problem ($($_.Exception.Message)); waiting for the service to stop" }
    try { (Get-Service -Name $Service).WaitForStatus('Stopped', [TimeSpan]::FromSeconds(30)) }
    catch { throw "Service $Service did not stop within 30 s." }
    $deadline = (Get-Date).AddSeconds(15)
    while (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) {
        if ((Get-Date) -gt $deadline) { throw "Port $Port is still in use after the service stopped." }
        Start-Sleep 1
    }
}

# Stop the service, point current at the release, start the service.
function Switch-Release([string]$Folder) {
    Stop-Api
    Set-CurrentRelease $Folder
    Start-Service -Name $Service
}

# Switch, then run the smoke checks. Returns $null when all pass, else what failed.
function Install-Release([string]$Folder) {
    try {
        Switch-Release $Folder
    } catch {
        return "switching failed: $($_.Exception.Message)"
    }
    Step "Smoke checks ($Base)"
    return Test-Release
}

function Get-Page([string]$Path) {
    Invoke-WebRequest -Uri "$Base$Path" -UseBasicParsing -TimeoutSec 10
}

# Returns $null when all checks pass, else what failed.
function Test-Release {
    $deadline = (Get-Date).AddSeconds(60)
    $problem = 'no answer'
    while ((Get-Date) -lt $deadline) {
        try {
            $health = (Get-Page '/api/health').Content | ConvertFrom-Json
            if ($health.status -ne 'ok') { $problem = "/api/health status $($health.status)"; Start-Sleep 3; continue }
            [void](Get-Page '/api/seasons')
            $page = (Get-Page '/').Content
            if ($page -notmatch 'id="root"') { return '/ did not return the web app' }
            return $null
        } catch {
            $problem = $_.Exception.Message
            Start-Sleep 3
        }
    }
    return "smoke checks failed for 60 s: $problem"
}

function Write-DeployLog([string]$Result, [string]$Detail) {
    $commit = ''
    $info = Join-Path $Release 'release.json'
    if (Test-Path $info) { $commit = (Get-Content $info -Raw | ConvertFrom-Json).commit }
    $line = '{0}  {1,-14} {2,-22} {3}  {4}' -f (Get-Date -Format s), $Tag, $Result, $commit, $Detail
    Add-Content -Path $Log -Value $line.TrimEnd() -Encoding utf8
}

# Keep the newest releases, the live one and the rollback target. Cleanup problems are only warnings:
# the deploy itself has already succeeded at this point.
function Remove-OldReleases([string[]]$Keep) {
    Get-ChildItem $Releases -Directory |
        Sort-Object CreationTime -Descending |
        Select-Object -Skip $KeepReleases |
        Where-Object { $Keep -notcontains $_.FullName } |
        ForEach-Object {
            Step "Removing old release $($_.Name)"
            try { Remove-Item $_.FullName -Recurse -Force -ErrorAction Stop }
            catch { Write-Warning "Could not remove $($_.TargetObject): $($_.Exception.Message)" }
        }
}

# Commit recorded in a release.json, from a release folder or from inside a release zip.
function Get-FolderCommit([string]$Folder) {
    $info = Join-Path $Folder 'release.json'
    if (Test-Path $info) { return (Get-Content $info -Raw | ConvertFrom-Json).commit }
    return $null
}
function Get-ZipCommit([string]$Zip) {
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $z = [IO.Compression.ZipFile]::OpenRead($Zip)
    try {
        $entry = $z.GetEntry('release.json')
        if (-not $entry) { return $null }
        $reader = New-Object IO.StreamReader($entry.Open())
        try { return ($reader.ReadToEnd() | ConvertFrom-Json).commit } finally { $reader.Dispose() }
    } finally { $z.Dispose() }
}

# --- Start ------------------------------------------------------------------

foreach ($path in @($EnvDir, $EnvFile)) {
    if (-not (Test-Path $path)) { throw "$path is missing. See the one-time setup in docs/operations/deploy.md." }
}
if (-not (Get-Service -Name $Service -ErrorAction SilentlyContinue)) {
    throw "Windows service $Service is missing. See the one-time setup in docs/operations/deploy.md."
}
New-Item -ItemType Directory -Force -Path $Releases | Out-Null

# One deploy per environment at a time: the open file is the lock. Windows releases it when this process
# ends for any reason (even if it's killed), so a crashed deploy never blocks the next one.
try {
    $lockStream = [System.IO.File]::Open($Lock, 'OpenOrCreate', 'ReadWrite', 'None')
} catch {
    throw "Another deploy to $Environment is running right now (it holds $Lock)."
}

$exitCode = 1
$logged = $false
try {
    Step "Deploying $Tag to $Environment (port $Port)"

    # 1-2. Unpack and install. An existing folder for this tag is reused only if it was built from the same
    # commit as the package (a moved or re-pushed tag must not deploy the old files).
    if ((Test-Path $Release) -and $Package) {
        $zipCommit = Get-ZipCommit $Package
        $dirCommit = Get-FolderCommit $Release
        if ($zipCommit -and $zipCommit -ne $dirCommit) {
            if ((Get-CurrentRelease) -eq $Release) {
                throw "$Tag is live but was built from commit $dirCommit; the package is $zipCommit. Don't move tags: release a new version number."
            }
            Step "Release folder $Tag was built from another commit ($dirCommit); reinstalling from the package"
            Remove-Item $Release -Recurse -Force
        }
    }
    if (Test-Path $Release) {
        Step "Release folder already on the VM, skipping install"
    } else {
        if (-not $Package) { throw "Release $Tag is not on the VM yet. Pass -Package <zip>." }
        if (-not (Test-Path $Python)) { throw "Python not found at $Python. See docs/operations/deploy.md." }
        Step "Unpacking $Package"
        $partial = "$Release.partial"
        if (Test-Path $partial) { Remove-Item $partial -Recurse -Force }
        Expand-Archive -Path $Package -DestinationPath $partial
        Step 'Installing into lib'
        $wheels = Join-Path $partial 'wheels'
        $lib = Join-Path $partial 'lib'
        Invoke-Native 'pip install' { & $Python -m pip install --no-index --find-links $wheels --target $lib --disable-pip-version-check --quiet velodrome }
        # pip --target builds in the account's private temp folder and moves the files here; moved files
        # keep that folder's permissions, so the service account couldn't read them. Reset to inherited.
        Invoke-Native 'Resetting permissions on lib' { icacls $lib /reset /T /C /Q | Out-Null }
        # Rename at the end, so a half-finished install never looks like a release.
        Rename-Item $partial $Release
    }
    if (-not (Test-Path (Join-Path $Release 'lib\velodrome'))) {
        throw "$Release has no lib\velodrome folder (built before 2026-11-14 with a .venv?). Deploy a newer release."
    }

    # 3. Database check before touching the running version.
    Step "Checking the database connection ($EnvFile)"
    $env:VELODROME_ENV_FILE = $EnvFile
    $env:PYTHONPATH = Join-Path $Release 'lib'
    $env:PYTHONNOUSERSITE = '1'
    try {
        Invoke-Native 'Database check' { & $Python -m velodrome.db.check }
    } catch {
        Write-DeployLog 'failed: database check' $_.Exception.Message
        $logged = $true
        throw
    }

    # 4-5. Switch and run the smoke checks.
    $previous = Get-CurrentRelease
    if ($previous -eq $Release) { $previous = $null }
    if ($previous -and -not (Test-Path (Join-Path $previous 'lib\velodrome'))) {
        Step "Previous release $(Split-Path $previous -Leaf) uses the old .venv layout; it can't be a rollback target"
        $previous = $null
    }
    Step "Switching $Environment to $Tag (previous: $(if ($previous) { Split-Path $previous -Leaf } else { 'none' }))"

    # 5. Smoke checks, rollback on failure.
    $problem = Install-Release $Release
    if ($problem) {
        if ($previous) {
            Step "Rolling back to $(Split-Path $previous -Leaf): $problem"
            $after = Install-Release $previous
            $state = if ($after) { "rollback ALSO failing: $after" } else { 'rolled back' }
            Write-DeployLog 'failed: rolled back' "$problem; $state"
        } else {
            Write-DeployLog 'failed: no rollback' $problem
        }
        $logged = $true
        throw "$Tag failed on $Environment. $problem"
    }

    # 6. Record and clean up.
    Write-DeployLog 'ok' ''
    Remove-OldReleases @($Release, $previous)
    Step "$Environment is now on $Tag ($Base)"
    $exitCode = 0
} catch {
    Write-Host "DEPLOY FAILED: $($_.Exception.Message)" -ForegroundColor Red
    if (-not $logged) { Write-DeployLog 'failed' $_.Exception.Message }
} finally {
    $lockStream.Dispose()
}
exit $exitCode
