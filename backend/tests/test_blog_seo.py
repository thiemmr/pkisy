# ruff: noqa: F401, F811
import json
import re
from html import unescape
from pathlib import Path
from xml.etree import ElementTree

from app import service
from app.blog_seo import BlogSeo
from app.models import BlogPost
from test_admin import accounts
from test_auth import setup
from test_blog import payload


def links(client):
    response = client.get("/sitemap.xml")
    assert response.headers["content-type"].startswith("application/xml")
    assert response.headers["cache-control"] == "no-store"
    return [
        item.text
        for item in ElementTree.fromstring(response.text).findall("{*}url/{*}loc")
    ]


def test_published_html_metadata_and_immediate_delete(accounts):
    admin, _, _, factory, _, _ = accounts
    body = payload(
        title='A "quoted" <title>',
        description='A & B "summary"',
        body="Text </script><script>alert(1)</script> __PIKSY_CARDS__",
    )
    assert admin.post("/api/admin/blog/posts", json=body).status_code == 201
    response = admin.get("/blog/a-new-story?campaign=x")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    head, html = response.text.split("</head>", 1)
    assert "A &quot;quoted&quot; &lt;title&gt; | Piksy" in head
    assert 'href="https://www.piksy.party/blog/a-new-story"' in head
    assert 'content="A &amp; B &quot;summary&quot;"' in head
    assert 'data-prerendered="blog"' in html
    assert "&lt;script&gt;alert(1)&lt;/script&gt; <strong>PIKSY_CARDS</strong>" in html
    assert "<script>alert(1)</script>" not in html
    raw = re.search(
        r'<script type="application/json" id="blog-data">(.*?)</script>', html
    ).group(1)
    assert "</script>" not in raw
    assert json.loads(raw)["posts"][0]["title"][0] == body["title"]
    assert "https://www.piksy.party/blog/a-new-story" in links(admin)
    assert body["title"] in unescape(admin.get("/blog").text)
    # Reading the database on each request also reflects content edits immediately.
    with service.transaction(factory) as db:
        post = db.get(BlogPost, "a-new-story")
        post.content = {**post.content, "title": ["Updated title"] * 4}
    assert "Updated title | Piksy" in admin.get("/blog/a-new-story").text
    assert admin.delete("/api/admin/blog/posts/a-new-story").status_code == 200
    assert "https://www.piksy.party/blog/a-new-story" not in links(admin)
    missing = admin.get("/blog/a-new-story")
    assert missing.status_code == 404
    assert missing.headers["x-robots-tag"] == "noindex"
    assert 'rel="canonical"' not in missing.text
    assert "Updated title" not in missing.text
    assert "__PIKSY_SLUG__" not in missing.text


def test_empty_blog_and_no_private_urls(accounts):
    admin = accounts[0]
    for post in admin.get("/api/blog/posts").json()["posts"]:
        admin.delete("/api/admin/blog/posts/" + post["slug"])
    assert links(admin) == ["https://www.piksy.party/", "https://www.piksy.party/blog"]
    page = admin.get("/blog")
    assert page.status_code == 200
    assert "Good company. Great stories." in page.text
    assert "__PIKSY_" not in page.text
    for path in [
        "/me",
        "/admin/blog",
        "/app",
        "/create",
        "/room/example",
        "/result/example",
        "/share/example",
        "/login",
    ]:
        response = admin.get(path)
        assert response.headers["x-robots-tag"] == "noindex"
    assert admin.get("/blog/not-published").status_code == 404
    assert admin.get("/blog/not-published/deeper").status_code == 404
    assert admin.get("/blog/").status_code == 308


def test_local_templates_never_publish_production_canonical(accounts, tmp_path):
    source = Path(__file__).resolve().parents[2] / "frontend/dist/blog-templates.json"
    templates = json.loads(source.read_text(encoding="utf-8"))
    templates["siteUrl"] = ""
    (tmp_path / "blog-templates.json").write_text(
        json.dumps(templates), encoding="utf-8"
    )
    seo = BlogSeo(tmp_path, accounts[3])
    response = seo.page()
    assert response.headers["x-robots-tag"] == "noindex"
    assert b'rel="canonical"' not in response.body
    assert not ElementTree.fromstring(seo.sitemap().body).findall("{*}url")


def test_markdown_without_category_or_color(accounts):
    admin = accounts[0]
    body = {"slug": "markdown-story", "title": "Markdown", "description": "Summary",
            "body": "## Heading\n\n**Bold** and *italic*\n\n- One\n- Two\n\n> Quote\n\n```python\nprint(1)\n```\n\n| Name | Value |\n| --- | --- |\n| A | B |\n\n[Safe](https://example.com)\n\n[Bad](javascript:alert(1))\n\n<img src=x onerror=alert(1)>"}
    response = admin.post("/api/admin/blog/posts", json=body)
    assert response.status_code == 201, response.text
    rendered = response.json()["post"]["sections"][0]["body_html"][0]
    for markup in ["<h2>Heading</h2>", "<strong>Bold</strong>", "<em>italic</em>",
                   "<li>One</li>", "<blockquote>", '<code class="language-python">',
                   "<table>", '<a href="https://example.com">Safe</a>']:
        assert markup in rendered
    assert '<img src=x' not in rendered
    assert 'href="javascript:' not in rendered
    page = admin.get("/blog/markdown-story").text
    assert rendered in page
    assert 'class="blog-category' not in page
    assert 'class="blog-card blog-' not in page
