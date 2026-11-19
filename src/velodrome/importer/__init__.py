"""TrainingPeaks importer: python -m velodrome.importer <command>

Design: docs/data/tp-ingestion-spec.md. Live TP calls only on the VM (TP_LIVE_CALLS=yes there);
everywhere else, tests use recorded responses.

Modules:
    config      settings from the environment (TP_* variables)
    tp_client   HTTP calls to TP: rate limit, retries, status checks
    token       token keeper: refresh token in dbo.tp_auth, rotated under a DB lock
    raw_store   every TP response saved as a gzip file + a row in dbo.tp_raw
    plan        roster -> import windows -> rider x month chunks, newest first
    mapping     TP JSON -> rows for the existing tables (pure functions, no DB)
    loader      writes one ride / one rider-range of metrics to the DB
    runlog      dbo.import_runs / import_chunks / import_errors
    jobs        backfill, daily, reload
    coverage    rider x month: rides in TP vs rides in the DB
"""
