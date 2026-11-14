"""The API serves the built web app when WEB_DIST_DIR is set (production on the VM)."""

import pytest
from fastapi.testclient import TestClient

from velodrome.api.app import create_app
from velodrome.api.deps import get_connection

INDEX = "<!doctype html><div id=root></div>"


class FakeResult:
    def scalar_one(self):
        return "NewVelodromeDatabase"

    def scalar(self):
        return None  # no workouts table


class FakeConnection:
    """Enough of a connection for /api/health."""

    def execute(self, statement):
        return FakeResult()


@pytest.fixture
def dist(tmp_path):
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text(INDEX)
    (dist / "assets" / "app-abc123.js").write_text("console.log('app')")
    (dist / "favicon.svg").write_text("<svg/>")
    (tmp_path / "secret.txt").write_text("outside the web app folder")
    return dist


@pytest.fixture
def client(dist):
    app = create_app(web_dist_dir=dist)
    app.dependency_overrides[get_connection] = FakeConnection
    return TestClient(app)


def test_root_returns_index(client):
    response = client.get("/")
    assert response.status_code == 200
    assert response.text == INDEX
    assert response.headers["cache-control"] == "no-cache"


@pytest.mark.parametrize("path", ["/riders", "/riders/12", "/compare?ids=1,2"])
def test_page_addresses_return_index(client, path):
    response = client.get(path)
    assert response.status_code == 200
    assert response.text == INDEX


def test_index_html_is_never_cached(client):
    assert client.get("/index.html").headers["cache-control"] == "no-cache"


def test_assets_and_top_level_files(client):
    assert client.get("/assets/app-abc123.js").text == "console.log('app')"
    assert client.get("/favicon.svg").text == "<svg/>"
    assert client.get("/assets/missing.js").status_code == 404


def test_api_routes_still_win(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["database"] == "NewVelodromeDatabase"


@pytest.mark.parametrize("path", ["/api", "/api/", "/api/no-such-thing"])
def test_unknown_api_path_is_404_json(client, path):
    response = client.get(path)
    assert response.status_code == 404
    assert response.json() == {"detail": "Not Found"}


def test_files_outside_the_folder_are_not_served(client):
    response = client.get("/..%2Fsecret.txt")
    assert "outside" not in response.text


def test_docs_still_served(client):
    assert client.get("/openapi.json").status_code == 200


def test_no_web_app_when_unset(monkeypatch):
    monkeypatch.delenv("WEB_DIST_DIR", raising=False)
    client = TestClient(create_app())
    assert client.get("/").status_code == 404
    assert client.get("/riders").status_code == 404


def test_web_dist_dir_from_environment(monkeypatch, dist):
    monkeypatch.setenv("WEB_DIST_DIR", str(dist))
    assert TestClient(create_app()).get("/riders").text == INDEX


def test_folder_without_index_fails_at_start(tmp_path):
    with pytest.raises(RuntimeError, match="no index.html"):
        create_app(web_dist_dir=tmp_path)
