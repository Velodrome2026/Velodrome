"""Write release.json into a release folder and zip it (used by .github/workflows/release.yml).

    python scripts/make_release_zip.py <folder> <zip> --tag v0.1.0 --commit <sha>

Paths in the zip always use "/", whatever the OS, so the VM's deploy script can find scripts/*.
"""

from __future__ import annotations

import argparse
import json
import zipfile
from datetime import UTC, datetime
from pathlib import Path


def make_release_zip(folder: Path, zip_path: Path, tag: str, commit: str) -> int:
    info = {"tag": tag, "commit": commit, "built": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")}
    (folder / "release.json").write_text(json.dumps(info, indent=2) + "\n", encoding="utf-8")
    files = sorted(p for p in folder.rglob("*") if p.is_file())
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for path in files:
            zf.write(path, path.relative_to(folder).as_posix())
    return len(files)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("folder", type=Path)
    parser.add_argument("zip", type=Path)
    parser.add_argument("--tag", required=True)
    parser.add_argument("--commit", required=True)
    args = parser.parse_args()
    count = make_release_zip(args.folder, args.zip, args.tag, args.commit)
    print(f"{args.zip}: {count} files")


if __name__ == "__main__":
    main()
