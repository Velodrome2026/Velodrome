<#
.SYNOPSIS
  Produce the team's dev backup from the local SQL Server container: remove secrets, back up, copy to ./backups.

.DESCRIPTION
  Run this only on the machine that holds the full production backup (restored with restore_db.ps1).
  It changes the LOCAL database in the container, never the VM.

  1. Checks that the container is healthy and the database exists.
  2. Scrubs secrets:
       - dbo.users: the password column (found by name) is set to NULL, or to an unusable marker
         if the column does not allow NULL. Every row.
       - dbo.tp_auth (if it exists): tokens overwritten, then all rows deleted (TrainingPeaks tokens).
         DELETE alone is not enough: the deleted row's bytes can stay on its page and reach the backup.
     Everything else (riders, workouts, forms, metrics) is left unchanged.
     Then drops statistics on those tables, cleans ghost records and wipes free space
     (sp_clean_db_free_space), so the old values are not left in the pages.
  3. Verifies that no password is left.
  4. BACKUP DATABASE ... WITH COPY_ONLY, CHECKSUM, then RESTORE VERIFYONLY, then scans the
     backup file for password-hash strings and for the real passwords and tokens read before the
     scrub. Stops if any are found. The same scan must first find them in the unscrubbed database
     file, so a broken scan cannot pass as clean. The values are never printed or written to disk.
  5. Copies the file to ./backups/velodrome_dev_<yyyy-MM-dd>.bak and removes the copy in the container.
  6. Zips it to ./backups/velodrome_dev_<yyyy-MM-dd>.zip (the .bak is kept next to it).

  Share ONLY the velodrome_dev_*.zip file with the team, never the full production backup.

  Usage:  .\scripts\make_dev_backup.ps1
          .\scripts\make_dev_backup.ps1 -DbName NewVelodromeDatabase -Container velodrome-mssql
#>
[CmdletBinding()]
param(
    [string]$DbName,
    [string]$Container = "velodrome-mssql"
)

$ErrorActionPreference = "Stop"
$OutputEncoding = New-Object System.Text.UTF8Encoding $false
# Some hosts (PowerShell 5.1) also send a BOM taken from the console input encoding; sqlcmd rejects it.
try { [Console]::InputEncoding = New-Object System.Text.UTF8Encoding $false } catch { }

$RepoRoot = Split-Path -Parent $PSScriptRoot
$BackupDir = Join-Path $RepoRoot "backups"
$ContainerDataDir = "/var/opt/mssql/data"
$Marker = "scrubbed-no-login"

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

function Invoke-Docker {
    $ErrorActionPreference = "Continue"
    docker @args 2>$null
}

function Quote-Ident([string]$Name) { return "[" + $Name.Replace("]", "]]") + "]" }
function Quote-Str([string]$Value) { return "N'" + $Value.Replace("'", "''") + "'" }

# Runs a T-SQL batch in the container as sa. SQL goes in over stdin; the sa password comes
# from the container's own environment, so it never appears on a command line.
function Invoke-Sql([string]$Sql, [switch]$Rows) {
    $ErrorActionPreference = "Continue"
    $sqlcmdArgs = @("-S", "localhost", "-U", "sa", "-C", "-b", "-i", "/dev/stdin")
    if ($Rows) { $sqlcmdArgs += @("-h", "-1", "-W", "-s", "|") }
    $output = $Sql | docker exec -i $Container bash -c 'SQLCMDPASSWORD=$MSSQL_SA_PASSWORD exec /opt/mssql-tools18/bin/sqlcmd $@' sqlcmd @sqlcmdArgs
    if ($LASTEXITCODE -ne 0) {
        $output | ForEach-Object { Write-Host $_ }
        Fail "sqlcmd failed (exit code $LASTEXITCODE)."
    }
    return $output
}

# --- Settings -------------------------------------------------------------------
$envFile = Read-DotEnv (Join-Path $RepoRoot ".env")
if (-not $DbName) { $DbName = $envFile["DB_NAME"] }
if (-not $DbName) { $DbName = "NewVelodromeDatabase" }
$db = Quote-Ident $DbName

$stamp = Get-Date -Format "yyyy-MM-dd"
$outName = "velodrome_dev_$stamp.bak"
$bakInContainer = "$ContainerDataDir/$outName"
$outPath = Join-Path $BackupDir $outName
$zipPath = [System.IO.Path]::ChangeExtension($outPath, ".zip")

Write-Host "Database:  $DbName (local container '$Container')"
Write-Host "Output:    $zipPath"

# --- Container and database -----------------------------------------------------
$health = Invoke-Docker inspect --format "{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}" $Container
if ($LASTEXITCODE -ne 0) { Fail "Container '$Container' not found, or Docker is not running. Start it with: docker compose up -d" }
if ($health -ne "healthy") { Fail "Container '$Container' is '$health', not healthy." }

$exists = Invoke-Sql -Rows "SET NOCOUNT ON; SELECT COUNT(*) FROM sys.databases WHERE name = $(Quote-Str $DbName) AND state_desc = 'ONLINE';"
if ((($exists | Select-Object -First 1) -as [int]) -ne 1) { Fail "Database $DbName is not online in the container. Run restore_db.ps1 first." }

# Counts the lines of a file in the container that match a byte pattern. The pattern goes in over stdin,
# so it never appears on a command line; tr removes the line ending PowerShell adds.
function Find-Secrets([string]$Pattern, [string]$Path) {
    $ErrorActionPreference = "Continue"
    $count = $Pattern | docker exec -i -e LC_ALL=C $Container bash -c 'tr -d [:cntrl:] | grep -a -c -P -f /dev/stdin $0' $Path 2>$null
    if ($LASTEXITCODE -gt 1 -or "$count".Trim() -notmatch '^\d+$') { return -1 }
    return [int]"$count".Trim()
}

# --- Secrets to look for later --------------------------------------------------
# The last 40 characters of every password and token, as hex, in both encodings SQL Server may store.
Write-Host "`nReading the secrets to look for..."
$secretRows = Invoke-Sql -Rows @"
SET NOCOUNT ON;
USE $db;
DECLARE @col sysname, @sql nvarchar(max);
SELECT TOP 1 @col = c.name
FROM sys.columns c
WHERE c.object_id = OBJECT_ID(N'dbo.users') AND c.name LIKE N'%pass%'
ORDER BY CASE WHEN c.name = N'password' THEN 0 ELSE 1 END;
IF @col IS NULL THROW 50001, 'No password column found in dbo.users.', 1;
CREATE TABLE #s (v nvarchar(40));
SET @sql = N'INSERT #s SELECT RIGHT(RTRIM(' + QUOTENAME(@col) + N'), 40) FROM dbo.users WHERE ' + QUOTENAME(@col) + N' <> N''$Marker'';';
EXEC sp_executesql @sql;
IF OBJECT_ID(N'dbo.tp_auth') IS NOT NULL
    EXEC (N'INSERT #s SELECT RIGHT(refresh_token, 40) FROM dbo.tp_auth UNION ALL SELECT RIGHT(access_token, 40) FROM dbo.tp_auth;');
CHECKPOINT;
SELECT DISTINCT CONVERT(varchar(200), CAST(v AS varbinary(80)), 2) FROM #s WHERE LEN(v) >= 8
UNION
SELECT DISTINCT CONVERT(varchar(200), CAST(CAST(v AS varchar(40)) AS varbinary(80)), 2) FROM #s WHERE LEN(v) >= 8;
SELECT 'file|' + physical_name FROM sys.database_files WHERE type = 0;
"@
$secretHex = @($secretRows | Where-Object { $_ -match '^[0-9A-F]{16,}$' })
$dataFiles = @($secretRows | Where-Object { $_ -match '^file\|' } | ForEach-Object { $_.Substring(5).Trim() })
$valuePattern = ($secretHex | ForEach-Object { $_ -replace '(..)', '\x$1' }) -join '|'
if ($secretHex.Count -eq 0) {
    Write-Host "  none: this database has no passwords or tokens (already scrubbed?)" -ForegroundColor Yellow
} else {
    $before = 0
    foreach ($file in $dataFiles) {
        $n = Find-Secrets $valuePattern $file
        if ($n -lt 0) { Fail "Could not scan $file for secrets. Nothing was changed." }
        $before += $n
    }
    if ($before -eq 0) { Fail "The secret scan does not find the known secrets in the unscrubbed database, so it can't be trusted. Nothing was changed." }
    Write-Host "  scan self-check passed (known secrets found before the scrub)"
}

# --- Scrub ----------------------------------------------------------------------
Write-Host "`nScrubbing secrets..."
$scrubSql = @"
SET NOCOUNT ON;
USE $db;
DECLARE @col sysname, @nullable bit, @sql nvarchar(max), @n int = 0, @tp int = -1;
SELECT TOP 1 @col = c.name, @nullable = c.is_nullable
FROM sys.columns c
WHERE c.object_id = OBJECT_ID(N'dbo.users') AND c.name LIKE N'%pass%'
ORDER BY CASE WHEN c.name = N'password' THEN 0 ELSE 1 END;
IF @col IS NULL THROW 50001, 'No password column found in dbo.users.', 1;
IF @nullable = 1
    SET @sql = N'UPDATE dbo.users SET ' + QUOTENAME(@col) + N' = NULL; SELECT @n = @@ROWCOUNT;';
ELSE
    SET @sql = N'UPDATE dbo.users SET ' + QUOTENAME(@col) + N' = N''scrubbed-no-login''; SELECT @n = @@ROWCOUNT;';
EXEC sp_executesql @sql, N'@n int OUTPUT', @n = @n OUTPUT;
IF OBJECT_ID(N'dbo.tp_auth') IS NOT NULL
BEGIN
    -- Overwrite in place first (same length): DELETE leaves the row's bytes on the page.
    UPDATE dbo.tp_auth SET refresh_token = REPLICATE(CAST(N'x' AS nvarchar(max)), LEN(refresh_token)),
                           access_token = REPLICATE(CAST(N'x' AS nvarchar(max)), LEN(access_token));
    DELETE FROM dbo.tp_auth;
    SET @tp = @@ROWCOUNT;
END;

-- UPDATE and DELETE do not erase the old bytes, and BACKUP copies pages as they are.
-- Drop auto/user statistics: their histograms keep real values (rebuilt automatically when needed).
DECLARE @drop nvarchar(max) = N'';
SELECT @drop += N'DROP STATISTICS ' + QUOTENAME(OBJECT_SCHEMA_NAME(s.object_id)) + N'.'
              + QUOTENAME(OBJECT_NAME(s.object_id)) + N'.' + QUOTENAME(s.name) + N'; '
FROM sys.stats s
WHERE s.object_id IN (OBJECT_ID(N'dbo.users'), OBJECT_ID(N'dbo.tp_auth'))
  AND (s.auto_created = 1 OR s.user_created = 1);
EXEC sp_executesql @drop;

-- DELETE and DROP STATISTICS leave ghost records (in tp_auth and in the system table
-- that holds the stats). Clear them now, otherwise sp_clean_db_free_space skips them.
DBCC FORCEGHOSTCLEANUP WITH NO_INFOMSGS;

-- Wipe leftover bytes (old values, cleared ghosts) from all pages before the backup.
DECLARE @this sysname = DB_NAME();
CHECKPOINT;
EXEC sp_clean_db_free_space @dbname = @this;
CHECKPOINT;

DECLARE @left int;
SET @sql = N'SELECT @left = COUNT(*) FROM dbo.users WHERE ' + QUOTENAME(@col) + N' IS NOT NULL AND ' + QUOTENAME(@col) + N' <> N''scrubbed-no-login'';';
EXEC sp_executesql @sql, N'@left int OUTPUT', @left = @left OUTPUT;
SELECT CONCAT(@col, N'|', @n, N'|', @tp, N'|', @left);
"@
$result = (Invoke-Sql -Rows $scrubSql | Where-Object { $_ -match '\|' } | Select-Object -Last 1)
$parts = $result -split '\|'
$col = $parts[0]; $scrubbed = $parts[1]; $tpDeleted = $parts[2]; $left = $parts[3]
Write-Host "  users.$col cleared on $scrubbed rows"
if ($tpDeleted -eq "-1") { Write-Host "  tp_auth: table does not exist (nothing to do)" } else { Write-Host "  tp_auth: $tpDeleted rows deleted" }
if ($left -ne "0") { Fail "$left users still have a password. Backup NOT created." }

# --- Backup ---------------------------------------------------------------------
Write-Host "`nBacking up..."
$null = Invoke-Sql @"
BACKUP DATABASE $db TO DISK = $(Quote-Str $bakInContainer) WITH COPY_ONLY, CHECKSUM, INIT, FORMAT, STATS = 25;
RESTORE VERIFYONLY FROM DISK = $(Quote-Str $bakInContainer) WITH CHECKSUM;
"@
Write-Host "  backup verified"

# Safety net: scan the raw backup file for secrets that survived the scrub.
# Password hashes: Argon2id (new), and what the old app stored (pbkdf2, scrypt, sha256$salt$hex).
$secretPattern = 'argon2id[$]v=|pbkdf2:sha256|scrypt:|sha256[$][A-Za-z0-9]+[$][0-9a-f]{64}'
$hits = Invoke-Docker exec $Container grep -a -c -E $secretPattern $bakInContainer
if ($LASTEXITCODE -gt 1 -or "$hits".Trim() -notmatch '^\d+$') {
    Fail "Could not scan the backup for secrets (grep exit code $LASTEXITCODE). Backup NOT shared; it is still in the container at $bakInContainer"
}
if ([int]"$hits".Trim() -ne 0) {
    $null = Invoke-Docker exec $Container rm -f $bakInContainer
    Fail "Backup still contains $("$hits".Trim()) password-hash strings. Backup deleted, NOT shared."
}
Write-Host "  no password hashes found in the backup file"
if ($secretHex.Count -gt 0) {
    $n = Find-Secrets $valuePattern $bakInContainer
    if ($n -ne 0) {
        $null = Invoke-Docker exec $Container rm -f $bakInContainer
        if ($n -lt 0) { Fail "Could not scan the backup for the real secrets. Backup deleted, NOT shared." }
        Fail "Backup still contains real passwords or TrainingPeaks tokens. Backup deleted, NOT shared."
    }
    Write-Host "  none of the real passwords or tokens found in the backup file"
}

# --- Copy out -------------------------------------------------------------------
if (-not (Test-Path $BackupDir)) { New-Item -ItemType Directory -Path $BackupDir | Out-Null }
$null = Invoke-Docker cp "${Container}:$bakInContainer" $outPath
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $outPath)) { Fail "docker cp failed; the backup is still in the container at $bakInContainer" }
$null = Invoke-Docker exec $Container rm -f $bakInContainer

# --- Zip ------------------------------------------------------------------------
# System.IO.Compression instead of Compress-Archive, which fails on files over 2 GB in PowerShell 5.1.
Write-Host "`nZipping..."
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
$zip = [System.IO.Compression.ZipFile]::Open($zipPath, [System.IO.Compression.ZipArchiveMode]::Create)
try {
    $null = [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
        $zip, $outPath, $outName, [System.IO.Compression.CompressionLevel]::Optimal)
} finally {
    $zip.Dispose()
}
$check = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
try {
    $entry = $check.Entries | Where-Object { $_.FullName -eq $outName }
    if (-not $entry -or $entry.Length -ne (Get-Item $outPath).Length) { Fail "The ZIP does not contain a complete $outName." }
} finally {
    $check.Dispose()
}

$bakGB = [math]::Round((Get-Item $outPath).Length / 1GB, 2)
$zipGB = [math]::Round((Get-Item $zipPath).Length / 1GB, 2)
Write-Host "`nDone." -ForegroundColor Green
Write-Host "  $zipPath ($zipGB GB, contains $outName, $bakGB GB)"
Write-Host "  Share ONLY the ZIP with the team. Never share the full production backup."
