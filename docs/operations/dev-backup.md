# Refreshing the team backup (maintainer only)

Team members never need this.

The maintainer holds the full production backup, restores it locally, then runs
`.\scripts\make_dev_backup.ps1`. The script clears the website passwords and the TrainingPeaks tokens,
scans the backup file for the real values it removed (it stops if any are left) and
writes `backups\velodrome_dev_<date>.bak` and `backups\velodrome_dev_<date>.zip`.
Upload only the ZIP to the team folder.
Never share the full production backup.
