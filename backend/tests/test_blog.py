"""Blog persistence, authorization, retries and migration regression coverage."""
# ruff: noqa: F401, F811
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.migrations import migrate
from app.models import BlogPost
from test_admin import accounts
from test_auth import setup


def payload(**changes):
    return {"slug": "a-new-story", "title": "新文章", "description": "文章摘要",
            "category": "聚会", "body": "第一段\n\n<script>alert(1)</script>",
            "theme": "pink", **changes}


def test_publish_read_retry_delete_and_migration(accounts):
    admin, _, _, factory, _, app = accounts
    with closing(TestClient(app)) as guest:
        original = guest.get("/api/blog/posts").json()["posts"]
        assert len(original) == 3
        assert original[0]["title"][1] == "好玩的游戏，从一个想法开始"
        response = admin.post("/api/admin/blog/posts", json=payload())
        assert response.status_code == 201, response.text
        post = response.json()["post"]
        assert post["title"] == ["新文章"] * 4
        assert "author_user_id" not in post
        assert guest.get("/api/blog/posts/a-new-story").json()["post"] == post
        assert guest.get("/api/blog/posts").json()["posts"][0] == post
        assert admin.post("/api/admin/blog/posts", json=payload()).json()["post"] == post
        assert admin.post("/api/admin/blog/posts", json=payload(title="替换")).status_code == 409
        migrate(factory.kw["bind"])
        assert guest.get("/api/blog/posts/a-new-story").json()["post"] == post
        for item in [post, *original]:
            assert admin.delete("/api/admin/blog/posts/" + item["slug"]).status_code == 200
        assert admin.delete("/api/admin/blog/posts/a-new-story").status_code == 200
        migrate(factory.kw["bind"])
        migrate(factory.kw["bind"])
        assert guest.get("/api/blog/posts").json() == {"posts": []}
        assert guest.get("/api/blog/posts/a-new-story").status_code == 404
        assert admin.get("/api/admin/blog/posts").json() == {"posts": []}


def test_admin_authorization_and_origin(accounts):
    admin, member, _, factory, identity, app = accounts
    slug = admin.get("/api/blog/posts").json()["posts"][0]["slug"]
    with closing(TestClient(app)) as guest:
        for client, expected in [(guest, 401), (member, 403)]:
            assert client.get("/api/admin/blog/posts").status_code == expected
            assert client.post("/api/admin/blog/posts", json=payload()).status_code == expected
            assert client.delete("/api/admin/blog/posts/" + slug).status_code == expected
    for method, path, kwargs in [
        ("POST", "/api/admin/blog/posts", {"json": payload()}),
        ("DELETE", "/api/admin/blog/posts/" + slug, {}),
    ]:
        assert admin.request(method, path, headers={"Origin": "https://evil.example"}, **kwargs).status_code == 403
    identity.admin_user_ids = frozenset()
    assert admin.post("/api/admin/blog/posts", json=payload()).status_code == 403
    assert admin.delete("/api/admin/blog/posts/" + slug).status_code == 403
    with factory() as db:
        assert len(list(db.scalars(select(BlogPost)))) == 3


@pytest.mark.parametrize("changes", [
    {"title": "   "}, {"body": "\n "}, {"description": ""}, {"category": " "},
    {"slug": "../evil"}, {"slug": "Upper Case"}, {"slug": "-bad-"},
    {"body": "x" * 50001}, {"theme": "invalid"}, {"author_user_id": "forged"},
])
def test_invalid_publication(accounts, changes):
    admin = accounts[0]
    assert admin.post("/api/admin/blog/posts", json=payload(**changes)).status_code == 422
    assert len(admin.get("/api/blog/posts").json()["posts"]) == 3


def test_parallel_publish_retries(accounts):
    admin, _, _, _, _, app = accounts
    cookies = dict(admin.cookies)

    def publish(_):
        with closing(TestClient(app, cookies=cookies)) as client:
            result = client.post("/api/admin/blog/posts", json=payload())
            assert result.status_code == 201, result.text
            return result.json()["post"]

    with ThreadPoolExecutor(max_workers=4) as pool:
        posts = list(pool.map(publish, range(4)))
    assert all(post == posts[0] for post in posts)
    assert len(admin.get("/api/blog/posts").json()["posts"]) == 4
