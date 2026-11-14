<#
.SYNOPSIS
  One-time VM setup for the TrainingPeaks importer: folders, permissions and two scheduled tasks,
  both created DISABLED. Run as Administrator on the VM. See docs/operations/importer.md.

.DESCRIPTION
  1. Creates C:\VelodromeApp\importer\{raw,logs} and copies run-importer.cmd there.
     Permissions: Administrators and SYSTEM full; the task account (default LOCAL SERVICE) may
     change raw and logs, and only read the rest.
  2. Registers two tasks, disabled, so nothing calls TrainingPeaks until a person enables them:
       "Velodrome importer daily"     every day 01:30   run-importer.cmd daily
       "Velodrome importer backfill"  every day 02:00   run-importer.cmd backfill --until 06:30
     The importer allows one run at a time (DB lock), so the backfill waits for nothing: if daily is
     still running it exits with code 3 and tries again the next night.
  Re-running the script updates the tasks (and keeps them disabled unless -Enable).

.PARAMETER Enable
  Enable both tasks now (only after the pilot, see docs/operations/importer.md).
#>
[CmdletBinding()]
param(
    [switch]$Enable,
    [string]$Account = 'NT AUTHORITY\LOCAL SERVICE',
    [string]$DailyAt = '01:30',
    [string]$BackfillAt = '02:00',
    [string]$BackfillUntil = '06:30'
)
$ErrorActionPreference = 'Stop'

$Root = 'C:\VelodromeApp\importer'
$Cmd = Join-Path $Root 'run-importer.cmd'
$EnvFile = 'C:\VelodromeApp\.env.importer'

# --- folders and permissions ---------------------------------------------------------------
foreach ($dir in $Root, (Join-Path $Root 'raw'), (Join-Path $Root 'logs')) {
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory $dir | Out-Null }
}
Copy-Item (Join-Path $PSScriptRoot 'run-importer.cmd') $Cmd -Force

# Not inheriting from C:\ (where every user may change files).
icacls $Root /inheritance:r /grant:r 'Administrators:(OI)(CI)F' 'SYSTEM:(OI)(CI)F' "${Account}:(OI)(CI)RX" | Out-Null
foreach ($sub in 'raw', 'logs') {
    icacls (Join-Path $Root $sub) /grant:r "${Account}:(OI)(CI)M" | Out-Null
}
if (Test-Path $EnvFile) {
    icacls $EnvFile /inheritance:r /grant:r 'Administrators:F' 'SYSTEM:F' "${Account}:R" | Out-Null
} else {
    Write-Warning "$EnvFile does not exist yet. Create it (see .env.example, importer section) before enabling the tasks."
}

# --- tasks -----------------------------------------------------------------------------------
$principal = New-ScheduledTaskPrincipal -UserId $Account -LogonType ServiceAccount -RunLevel Limited
function Register-ImporterTask([string]$Name, [string]$At, [string]$Arguments, [TimeSpan]$Limit) {
    $action = New-ScheduledTaskAction -Execute $Cmd -Argument $Arguments -WorkingDirectory $Root
    $trigger = New-ScheduledTaskTrigger -Daily -At $At
    $settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit $Limit -MultipleInstances IgnoreNew `
        -StartWhenAvailable -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries
    $task = Register-ScheduledTask -TaskName $Name -TaskPath '\Velodrome\' -Action $action -Trigger $trigger `
        -Principal $principal -Settings $settings -Description 'TrainingPeaks importer. docs/operations/importer.md' -Force
    if ($Enable) { Enable-ScheduledTask -InputObject $task | Out-Null } else { Disable-ScheduledTask -InputObject $task | Out-Null }
    $state = (Get-ScheduledTask -TaskName $Name -TaskPath '\Velodrome\').State
    Write-Host ("  {0,-30} {1,-6} {2}  ({3})" -f $Name, $At, $Arguments, $state)
}

Write-Host 'Scheduled tasks:'
Register-ImporterTask 'Velodrome importer daily' $DailyAt 'daily' ([TimeSpan]::FromHours(1))
Register-ImporterTask 'Velodrome importer backfill' $BackfillAt "backfill --until $BackfillUntil" ([TimeSpan]::FromHours(5))

if (-not $Enable) {
    Write-Host "`nBoth tasks are DISABLED. Enable them after the pilot: re-run with -Enable."
}
