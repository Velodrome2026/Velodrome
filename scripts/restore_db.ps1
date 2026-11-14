<#
.SYNOPSIS
  Restore a .bak from ./backups into the local SQL Server container and shrink the log.

.DESCRIPTION
  1. Checks that the container is healthy and that there is enough free disk space; stops if not
     (about 6 GB: the 3.4 GB log of the VM database is recreated before it is shrunk).
  2. RESTORE FILELISTONLY to read the logical file names, then RESTORE ... WITH MOVE, REPLACE.
  3. Sets the database to SIMPLE recovery and shrinks the log file.
  4. With DB_AUTH=sql and DB_USER other than sa: creates or updates the SQL login from .env
     (no password expiry) and maps the restored (orphaned) database user to it, as db_owner.

  If the database already exists, the script stops unless -Force is given (the restore replaces it).

  Run from anywhere:  .\scripts\restore_db.ps1
                      .\scripts\restore_db.ps1 -BakFile velodrome_dev_2026-11-01.bak
                      .\scripts\restore_db.ps1 -Force

.PARAMETER BakFile
  File name inside ./backups. Default: the newest *.bak there.
.PARAMETER DbName
  Database name to restore as. Default: DB_NAME from .env, else NewVelodromeDatabase.
.PARAMETER Force
  Replace the database if it already exists. Without it the script stops.
.PARAMETER Container
  Container name. Default: velodrome-mssql (see docker-compose.yml).
#>
[CmdletBinding()]
param(
    [string]$BakFile,
    [string]$DbName,
    [string]$Container = "velodrome-mssql",
    [switch]$Force
)

$ErrorActionPreference = "Stop"
# PowerShell 5.1 pipes text to native programs as ASCII by default.
$OutputEncoding = New-Object System.Text.UTF8Encoding $false
# Some hosts (PowerShell 5.1) also send a BOM taken from the console input encoding; sqlcmd rejects it.
try { [Console]::InputEncoding = New-Object System.Text.UTF8Encoding $false } catch { }

$RequiredFreeGB = 6
$RepoRoot = Split-Path -Parent $PSScriptRoot
$BackupDir = Join-Path $RepoRoot "backups"
$ContainerBackupDir = "/var/opt/mssql/backup"
$ContainerDataDir = "/var/opt/mssql/data"

function Fail([string]$Message) {
    Write-Host "ERROR: $Message" -ForegroundColor Red
    exit 1
}

function Read-DotEnv([string]$Path) {
    $values = @{}
    if (-not (Test-Path $Path)) { return $values }
    foreach ($line in Get-Content -Path $Path -Encoding UTF8) {
        $trimmed = $line.Trim()
        if ($trimmed -eq "" -or $trimmed.StartsWith("#")) { continue }
        $eq = $trimmed.IndexOf("=")
        if ($eq -lt 1) { continue }
        $key = $trimmed.Substring(0, $eq).Trim()
        $value = $trimmed.Substring($eq + 1).Trim()
        if ($value.Length -ge 2 -and (($value[0] -eq '"' -and $value[-1] -eq '"') -or ($value[0] -eq "'" -and $value[-1] -eq "'"))) {
            $value = $value.Substring(1, $value.Length - 2)
        }
        $values[$key] = $value
    }
    return $values
}

# Runs docker without stderr output. Under ErrorActionPreference=Stop, PowerShell 5.1 turns any
# native stderr line into a terminating error, so callers check $LASTEXITCODE instead.
function Invoke-Docker {
    $ErrorActionPreference = "Continue"
    docker @args 2>$null
}

function Quote-Ident([string]$Name) { return "[" + $Name.Replace("]", "]]") + "]" }
function Quote-Str([string]$Value) { return "N'" + $Value.Replace("'", "''") + "'" }

# Runs a T-SQL batch in the container as sa. The SQL goes in over stdin and the sa password
# comes from the container's own environment, so neither appears on a command line.
function Invoke-Sql([string]$Sql, [switch]$Rows) {
    $ErrorActionPreference = "Continue"
    $sqlcmdArgs = @("-S", "localhost", "-U", "sa", "-C", "-b", "-i", "/dev/stdin")
    if ($Rows) { $sqlcmdArgs += @("-h", "-1", "-W", "-s", "|") }
    # No double quotes in the bash command: PowerShell 5.1 drops them from native arguments.
    # That is safe here because none of the sqlcmd arguments contain spaces.
    $output = $Sql | docker exec -i $Container bash -c 'SQLCMDPASSWORD=$MSSQL_SA_PASSWORD exec /opt/mssql-tools18/bin/sqlcmd $@' sqlcmd @sqlcmdArgs
    if ($LASTEXITCODE -ne 0) {
        $output | ForEach-Object { Write-Host $_ }
        Fail "sqlcmd failed (exit code $LASTEXITCODE)."
    }
    return $output
}

# --- Settings -----------------------------------------------------------------
$envFile = Read-DotEnv (Join-Path $RepoRoot ".env")
if (-not $DbName) { $DbName = $envFile["DB_NAME"] }
if (-not $DbName) { $DbName = "NewVelodromeDatabase" }

# --- Backup file ----------------------------------------------------------------
if ($BakFile) {
    $bakPath = Join-Path $BackupDir (Split-Path -Leaf $BakFile)
    if (-not (Test-Path $bakPath)) { Fail "Backup not found: $bakPath" }
    $bak = Get-Item $bakPath
} else {
    $bak = Get-ChildItem -Path $BackupDir -Filter *.bak -File -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (-not $bak) { Fail "No .bak file in $BackupDir. Extract the ZIP from the team folder and put the .bak there first." }
}
$bakSizeGB = [math]::Round($bak.Length / 1GB, 2)
Write-Host "Backup:    $($bak.Name) ($bakSizeGB GB)"
Write-Host "Database:  $DbName"
Write-Host "Container: $Container"

# --- Container ------------------------------------------------------------------
$health = Invoke-Docker inspect --format "{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}" $Container
if ($LASTEXITCODE -ne 0) { Fail "Container '$Container' not found, or Docker is not running. Start it with: docker compose up -d" }
if ($health -ne "healthy") { Fail "Container '$Container' is '$health', not healthy. Wait a moment or check: docker compose logs mssql" }

# --- Free disk space ------------------------------------------------------------
$warnings = @()
$df = Invoke-Docker exec $Container df -Pk /var/opt/mssql
if ($LASTEXITCODE -eq 0 -and $df.Count -ge 2) {
    $freeGB = [math]::Round([double](($df[1] -split "\s+")[3]) / 1MB, 1)
    Write-Host "Free in container volume: $freeGB GB"
    if ($freeGB -lt $RequiredFreeGB) { $warnings += "Only $freeGB GB free in the Docker volume." }
}
if ([System.Environment]::OSVersion.Platform -eq "Win32NT") {
    # Docker Desktop keeps its disk image under %LOCALAPPDATA%\Docker by default.
    $driveName = (Get-Item $env:LOCALAPPDATA).PSDrive.Name
    $hostFreeGB = [math]::Round((Get-PSDrive $driveName).Free / 1GB, 1)
    Write-Host "Free on host drive ${driveName}: $hostFreeGB GB"
    if ($hostFreeGB -lt $RequiredFreeGB) { $warnings += "Only $hostFreeGB GB free on drive ${driveName}:." }
}
if ($warnings.Count -gt 0) {
    $warnings | ForEach-Object { Write-Host $_ -ForegroundColor Red }
    Fail "The restore needs at least $RequiredFreeGB GB of free disk space: the 3.4 GB log is recreated before it is shrunk. Free some space and run again."
}

# --- Existing database ----------------------------------------------------------
$exists = Invoke-Sql -Rows "SET NOCOUNT ON; SELECT COUNT(*) FROM sys.databases WHERE name = $(Quote-Str $DbName);"
if ((($exists | Select-Object -First 1) -as [int]) -eq 1 -and -not $Force) {
    Fail "Database '$DbName' already exists in the container. Restoring replaces it and all local changes are lost. Run again with -Force to replace it."
}

# --- Restore --------------------------------------------------------------------
$bakInContainer = "$ContainerBackupDir/$($bak.Name)"

Write-Host "`nReading file list..."
$fileList = Invoke-Sql -Rows "SET NOCOUNT ON; RESTORE FILELISTONLY FROM DISK = $(Quote-Str $bakInContainer);"
$moves = @()
$logLogicalName = $null
$dataIndex = 0
$logIndex = 0
foreach ($line in $fileList) {
    $cols = $line -split "\|"
    if ($cols.Count -lt 3) { continue }
    $logical = $cols[0].Trim()
    $type = $cols[2].Trim()
    if ($type -eq "D") {
        $suffix = if ($dataIndex -eq 0) { ".mdf" } else { "_$dataIndex.ndf" }
        $dataIndex++
        $target = "$ContainerDataDir/$DbName$suffix"
    } elseif ($type -eq "L") {
        $suffix = if ($logIndex -eq 0) { "_log.ldf" } else { "_log$logIndex.ldf" }
        $logIndex++
        if (-not $logLogicalName) { $logLogicalName = $logical }
        $target = "$ContainerDataDir/$DbName$suffix"
    } else {
        Fail "Unsupported file type '$type' for '$logical' in the backup."
    }
    Write-Host "  $type  $logical -> $target"
    $moves += "MOVE $(Quote-Str $logical) TO $(Quote-Str $target)"
}
if ($dataIndex -eq 0 -or -not $logLogicalName) { Fail "Could not read data/log files from the backup." }

$db = Quote-Ident $DbName
Write-Host "`nRestoring..."
# If the RESTORE fails, the CATCH puts the existing database back to MULTI_USER
# instead of leaving it locked in SINGLE_USER.
$restoreSql = @"
IF DB_ID($(Quote-Str $DbName)) IS NOT NULL
    ALTER DATABASE $db SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
BEGIN TRY
    RESTORE DATABASE $db FROM DISK = $(Quote-Str $bakInContainer)
    WITH $($moves -join ", "), REPLACE, STATS = 10;
END TRY
BEGIN CATCH
    IF DB_ID($(Quote-Str $DbName)) IS NOT NULL AND DATABASEPROPERTYEX($(Quote-Str $DbName), 'UserAccess') = 'SINGLE_USER'
        ALTER DATABASE $db SET MULTI_USER;
    THROW;
END CATCH;
ALTER DATABASE $db SET MULTI_USER;
"@
Invoke-Sql $restoreSql | ForEach-Object { Write-Host "  $_" }

Write-Host "`nSwitching to SIMPLE recovery and shrinking the log..."
Invoke-Sql @"
ALTER DATABASE $db SET RECOVERY SIMPLE;
USE $db;
CHECKPOINT;
DBCC SHRINKFILE ($(Quote-Str $logLogicalName), 64) WITH NO_INFOMSGS;
"@ | Out-Null

# --- Login for the app ----------------------------------------------------------
$auth = "$($envFile["DB_AUTH"])".ToLower()
$user = $envFile["DB_USER"]
$password = $envFile["DB_PASSWORD"]
if ($auth -eq "sql" -and $user -and $user -ne "sa") {
    if (-not $password) { Fail "DB_PASSWORD is empty in .env; cannot create login '$user'." }
    Write-Host "`nMapping database user '$user' to a local login..."
    $u = Quote-Ident $user
    Invoke-Sql @"
IF SUSER_ID($(Quote-Str $user)) IS NULL
    CREATE LOGIN $u WITH PASSWORD = $(Quote-Str $password), CHECK_POLICY = OFF, CHECK_EXPIRATION = OFF, DEFAULT_DATABASE = $db;
ELSE
    ALTER LOGIN $u WITH PASSWORD = $(Quote-Str $password), CHECK_POLICY = OFF, CHECK_EXPIRATION = OFF, DEFAULT_DATABASE = $db;
USE $db;
IF DATABASE_PRINCIPAL_ID($(Quote-Str $user)) IS NULL
    CREATE USER $u FOR LOGIN $u;
ELSE
    ALTER USER $u WITH LOGIN = $u;
ALTER ROLE db_owner ADD MEMBER $u;
"@ | Out-Null
} else {
    Write-Host "`nSkipping login setup (DB_AUTH is not sql, or DB_USER is sa/empty)."
}

# --- Result ---------------------------------------------------------------------
Write-Host "`nFile sizes after restore:"
Invoke-Sql -Rows @"
SET NOCOUNT ON;
USE $db;
SELECT name, type_desc, CAST(size / 128 AS varchar(20)) + ' MB' FROM sys.database_files;
"@ | ForEach-Object { Write-Host "  $_" }

Write-Host "`nDone. Check the connection with: python -m velodrome.db.check" -ForegroundColor Green
