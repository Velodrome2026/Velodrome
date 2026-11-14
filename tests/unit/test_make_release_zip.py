import json
import sys
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
from make_release_zip import make_release_zip  # noqa: E402


def test_zip_has_posix_paths_and_release_info(tmp_path):
    folder = tmp_path / "pkg"
    (folder / "scripts").mkdir(parents=True)
    (folder / "web" / "assets").mkdir(parents=True)
    (folder / "scripts" / "deploy.ps1").write_text("# deploy")
    (folder / "web" / "assets" / "app.js").write_text("app")
    zip_path = tmp_path / "velodrome-v0.1.0.zip"

    count = make_release_zip(folder, zip_path, tag="v0.1.0", commit="abc123")

    assert count == 3
    with zipfile.ZipFile(zip_path) as zf:
        assert sorted(zf.namelist()) == ["release.json", "scripts/deploy.ps1", "web/assets/app.js"]
        info = json.loads(zf.read("release.json"))
    assert info["tag"] == "v0.1.0"
    assert info["commit"] == "abc123"
    assert info["built"].endswith("Z")
