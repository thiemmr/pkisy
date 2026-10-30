"""Fill build-generated React markup with public data; no runtime Node service."""

import json
import re
from html import escape
from xml.etree.ElementTree import Element, SubElement, tostring

from fastapi import HTTPException
from fastapi.encoders import jsonable_encoder
from fastapi.responses import HTMLResponse, Response

from .blog import published_posts

SLOT = re.compile(r"__PIKSY_([A-Z_]+)__")


def fill(template, values):
    # One pass: user text resembling a template token is never interpreted.
    return SLOT.sub(lambda match: values[match[1]], template)


class BlogSeo:
    def __init__(self, directory, factory):
        self.factory = factory
        path = directory / "blog-templates.json"
        self.templates = (
            json.loads(path.read_text(encoding="utf-8")) if path.is_file() else None
        )

    def data(self):
        if self.templates is None:
            raise HTTPException(503, "Blog templates missing; rebuild the frontend")
        with self.factory() as db:
            return published_posts(db)

    def page(self, slug=None):
        posts = self.data()
        t = self.templates
        post = next((p for p in posts if p["slug"] == slug), None) if slug else None
        missing = slug is not None and post is None

        def fields(p):
            return {
                key.upper(): escape(p[key][0] if key != "slug" else p[key], quote=True)
                for key in ("slug", "title", "description", "category")
            }

        cards = "".join(
            fill(t["cards"][p["theme"]], fields(p))
            for p in posts
            if not post or p["slug"] != post["slug"]
        )
        if post:
            sections = "".join(
                fill(
                    t["section" if s["title"][0] else "untitledSection"],
                    {
                        "HEADING": escape(s["title"][0]),
                        "BODY": s["body_html"][0],
                    },
                )
                for s in post["sections"]
            )
            example = (
                fill(t["example"], {"EXAMPLE_BODY": escape(post["example"][0])})
                if post.get("example")
                else ""
            )
            markup = fill(
                t["articles"][post["theme"]],
                {
                    **fields(post),
                    "CARDS": cards,
                    "SECTIONS": sections,
                    "EXAMPLE": example,
                },
            )
            title, description = post["title"][0] + " | Piksy", post["description"][0]
        elif missing:
            markup = fill(t["missing"], {"SLUG": escape(slug, quote=True)})
            title, description = t["missingTitle"], t["description"]
        else:
            markup = fill(t["index"], {"CARDS": cards}) if posts else t["empty"]
            title, description = t["title"], t["description"]
        canonical = t["siteUrl"] + "/blog" + ("/" + slug if slug else "")
        meta = (
            '<meta data-blog-seo name="robots" content="noindex" />'
            if missing or not t["siteUrl"]
            else '<link data-blog-seo rel="canonical" href="'
            + escape(canonical, quote=True)
            + '" />'
        )
        payload = json.dumps(
            jsonable_encoder(
                {
                    "posts": posts,
                    "defaultTitle": t["defaultTitle"],
                    "defaultDescription": t["defaultDescription"],
                }
            ),
            ensure_ascii=False,
            separators=(",", ":"),
        )
        payload = (
            payload.replace("<", "\\u003c")
            .replace(">", "\\u003e")
            .replace("&", "\\u0026")
        )
        html = fill(
            t["shell"],
            {
                "META_TITLE": escape(title),
                "META_DESCRIPTION": escape(description, quote=True),
                "META": meta,
                "MARKUP": markup,
                "DATA": payload,
            },
        )
        headers = {"Cache-Control": "no-store"}
        if missing or not t["siteUrl"]:
            headers["X-Robots-Tag"] = "noindex"
        return HTMLResponse(html, status_code=404 if missing else 200, headers=headers)

    def sitemap(self):
        posts = self.data()
        root = Element("urlset", xmlns="http://www.sitemaps.org/schemas/sitemap/0.9")
        if self.templates["siteUrl"]:
            for path in ["/", "/blog", *("/blog/" + p["slug"] for p in posts)]:
                SubElement(SubElement(root, "url"), "loc").text = (
                    self.templates["siteUrl"] + path
                )
        return Response(
            tostring(root, encoding="utf-8", xml_declaration=True),
            media_type="application/xml",
            headers={"Cache-Control": "no-store"},
        )
