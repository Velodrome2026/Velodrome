# TrainingPeaks responses for tests

**The files here are synthetic** (written by hand in the shape we expect from the TP API, no real
rider data). The pilot on the VM records real responses (names replaced, GPS removed) and they
replace these files; then the parsers in `src/velodrome/importer/mapping.py` are checked against them.

Live TP calls are made only on the VM (docs/data/tp-ingestion-spec.md). Never record from a laptop.

| File | Endpoint |
|---|---|
| `workouts.json` | `/v2/workouts/{athlete}/{from}/{to}`: one ridden bike workout, one planned-only, one run |
| `meanmaxes.json` | `/v2/workouts/{athlete}/id/{workout}/meanmaxes` |
| `timeinzones.json` | `/v2/workouts/{athlete}/id/{workout}/timeinzones` |
| `details.json` | `/v2/workouts/{athlete}/id/{workout}/details` (a short 1-second stream with gaps) |
| `metrics.json` | `/v2/metrics/{athlete}/{from}/{to}` |
