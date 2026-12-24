"""The API serves the built web app when WEB_DIST_DIR is set (production on the VM)."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from velodrome.api.app import create_app

INDEX = "<!doctype html><div id=root></div>"


@pytest.fixture
def dist(tmp_path):
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text(INDEX)
    (dist / "assets" / "app-abc123.js").write_text("console.log('app')")
    (dist / "favicon.svg").write_text("<svg/>")
    return dist


@pytest.fixture
def client(make_client, dist):
    return make_client(web_dist_dir=dist)


@pytest.mark.parametrize("path", ["/", "/index.html", "/any/page?with=query"])
def test_page_addresses_return_index_and_it_is_never_cached(client, path):
    response = client.get(path)
    assert response.status_code == 200
    assert response.text == INDEX
    assert response.headers["cache-control"] == "no-cache"


def test_assets_and_top_level_files(client):
    assert client.get("/assets/app-abc123.js").text == "console.log('app')"
    assert client.get("/favicon.svg").text == "<svg/>"
    assert client.get("/assets/missing.js").status_code == 404


def test_api_routes_and_docs_still_win(client):
    assert client.get("/api/health").json()["database"] == "NewVelodromeDatabase"
    assert "/api/health" in client.get("/openapi.json").json()["paths"]


@pytest.mark.parametrize("path", ["/api", "/api/", "/api/no-such-thing"])
def test_unknown_api_path_is_404_json(client, path):
    response = client.get(path)
    assert response.status_code == 404
    assert response.json() == {"detail": "Not Found"}


@pytest.mark.parametrize(
    "path",
    ["/..%2Fsecret.txt", "/%5C%5Cserver.example%5Cshare%5Cx", "///server.example/share/x", "/C:%5Csecret.txt"],
)
def test_a_request_path_is_never_looked_up_on_disk(client, monkeypatch, path):
    def touched(self, *args, **kwargs):
        raise AssertionError(f"looked up {self}")

    with monkeypatch.context() as patch:
        patch.setattr(Path, "stat", touched)
        patch.setattr(Path, "resolve", touched)
        assert client.get(f"http://testserver{path}").text == INDEX


def test_no_web_app_when_unset(monkeypatch):
    monkeypatch.delenv("WEB_DIST_DIR", raising=False)
    assert TestClient(create_app()).get("/").status_code == 404


def test_web_dist_dir_from_environment(monkeypatch, dist):
    monkeypatch.setenv("WEB_DIST_DIR", str(dist))
    assert TestClient(create_app()).get("/").text == INDEX


def test_folder_without_index_fails_at_start(tmp_path):
    with pytest.raises(RuntimeError, match="no index.html"):
        create_app(web_dist_dir=tmp_path)
