"""HTTP/registry checks against the real frontend build, without user data or AI."""
import json
import os
from html import unescape
from pathlib import Path
import subprocess
import sys
from xml.etree import ElementTree

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app.catalog import game_modes
from app.database import make_engine
from app.main import create_app

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture
def client(tmp_path):
    engine = make_engine(f"sqlite:///{tmp_path / 'seo.db'}")
    factory = sessionmaker(engine, expire_on_commit=False)
    app = create_app(engine, factory, static_dir=ROOT / "frontend/dist")
    # No lifespan needed: static responses and catalog must require no database.
    with TestClient(app, raise_server_exceptions=True) as client:
        yield client
    engine.dispose()


def test_built_home_and_seo_http_responses(client):
    home = client.get("/")
    assert home.status_code == 200, "Build the frontend before running SEO tests"
    assert home.headers["content-type"].startswith("text/html")
    head, body = home.text.split("</head>", 1)
    assert '<html lang="en">' in head
    assert '<title>Piksy · Social games for any group</title>' in head
    assert 'name="description"' in head
    assert 'data-prerendered="home"' in body
    assert "You bring the idea." in body
    assert "How It Works" in body
    for mode in game_modes()["modes"]:
        assert f'data-mode="{mode["id"]}"' in body
        assert mode["names"]["en"] in unescape(body)
        assert mode["descriptions"]["en"] in unescape(body)
    for path in ("/app", "/blog", "/price", "/terms", "/privacy", "/refund"):
        assert f'href="{path}"' in body
    sitemap = client.get("/sitemap.xml")
    assert sitemap.status_code == 200
    assert sitemap.headers["content-type"].startswith("application/xml")
    urls = ElementTree.fromstring(sitemap.text).findall("{*}url/{*}loc")
    robots = client.get("/robots.txt")
    assert robots.status_code == 200
    assert robots.headers["content-type"].startswith("text/plain")
    assert "Allow: /" in robots.text
    if urls:
        assert len(urls) == 2 + len(client.get("/api/blog/posts").json()["posts"])
        canonical = urls[0].text
        assert f'<link rel="canonical" href="{canonical}"' in head
        assert f"Sitemap: {canonical}sitemap.xml" in robots.text
        assert canonical.startswith("https://")
    else:
        assert 'name="robots" content="noindex"' in head
        assert 'rel="canonical"' not in head
        assert "Sitemap:" not in robots.text
    assert "set-cookie" not in home.headers


@pytest.mark.parametrize("path", [
    "/app", "/create", "/me", "/admin", "/room/example",
    "/play/example", "/result/example", "/share/example",
])
def test_application_routes_keep_original_entry(client, path):
    response = client.get(path)
    assert response.status_code == 200
    assert '<div id="root"></div>' in response.text
    assert 'data-prerendered="home"' not in response.text
    assert 'rel="canonical"' not in response.text


def test_missing_seo_files_never_fall_back_to_spa(tmp_path):
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("SPA", encoding="utf-8")
    app = create_app(static_dir=tmp_path)
    # Deliberately don't run app lifespan against default services.
    client = TestClient(app)
    assert client.get("/sitemap.xml").status_code == 404
    assert client.get("/robots.txt").status_code == 404
    assert client.get("/").status_code == 503
    assert client.get("/app").text == "SPA"


def test_price_is_rendered_without_js_and_assets_are_compressed(client):
    page = client.get("/price", headers={"Accept-Encoding": "gzip"})
    assert page.status_code == 200
    assert 'data-prerendered="price"' in page.text
    assert "$4.99" in page.text and "$9.99" in page.text
    assert page.headers["content-encoding"] == "gzip"
    import re
    script = re.search(r'src="(/assets/[^\"]+\.js)"', page.text)[1]
    asset = client.get(script, headers={"Accept-Encoding": "gzip"})
    assert asset.headers["content-encoding"] == "gzip"
    assert asset.headers["cache-control"] == "public, max-age=31536000, immutable"
    assert "set-cookie" not in asset.headers
    assert client.get("/api/auth/me").headers["cache-control"] == "no-store"


def test_offline_export_matches_api_and_built_snapshot(client):
    result = subprocess.run(
        [sys.executable, str(ROOT / "scripts/export_game_modes.py")],
        env={**os.environ, "DATABASE_URL": "unsupported://must-not-use", "AI_API_KEY": "must-not-use"},
        check=True, capture_output=True, text=True,
    )
    catalog = json.loads(result.stdout)
    assert catalog == client.get("/api/game-modes").json()
    assert catalog == json.loads((ROOT / "frontend/src/generated/catalog.json").read_text(encoding="utf-8"))
