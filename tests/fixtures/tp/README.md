# TrainingPeaks responses for tests

**The numbers here are made up; the shapes are real.** The pilot on the VM (2026-11-14, one rider-month
from 2024) showed the real response layout, and these files follow it: `MeanMaxPowers.MeanMaxes` keyed
`"5Seconds"` … `"3Hours"`, zones keyed `"0"`, `"1"`, … (a rider can have 10 power zones; the table has
6 columns), `/details` as `WorkoutChannels.Channels` + `Data[].Values` in channel order. No real rider
data is committed: check a new layout on the VM and copy only its shape here.

Live TP calls are made only on the VM (docs/data/tp-ingestion-spec.md). Never record from a laptop.

| File | Endpoint |
|---|---|
| `workouts.json` | `/v2/workouts/{athlete}/{from}/{to}`: one ridden bike workout, one planned-only, one run |
| `meanmaxes.json` | `/v2/workouts/{athlete}/id/{workout}/meanmaxes` |
| `timeinzones.json` | `/v2/workouts/{athlete}/id/{workout}/timeinzones` |
| `details.json` | `/v2/workouts/{athlete}/id/{workout}/details` (a short 1-second stream with gaps) |
| `metrics.json` | `/v2/metrics/{athlete}/{from}/{to}` |
