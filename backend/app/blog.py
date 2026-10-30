"""Persistent public stories with session-authorized administrator publishing."""

from typing import Literal
from functools import lru_cache
from markdown_it import MarkdownIt

from fastapi import APIRouter, HTTPException, Request
from pydantic import Field, field_validator
from sqlalchemy import select

from . import service
from .admin import AdminService
from .ai.schemas import StrictModel
from .games import lock_token
from .models import BlogPost, as_utc


class PublishInput(StrictModel):
    slug: str = Field(min_length=1, max_length=100, pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
    title: str = Field(min_length=1, max_length=160)
    description: str = Field(min_length=1, max_length=500)
    category: str = Field(default="", max_length=60)
    body: str = Field(min_length=1, max_length=50000)
    theme: Literal["yellow", "pink", "blue"] = "yellow"

    @field_validator("title", "description", "category", "body")
    @classmethod
    def nonblank(cls, value):
        value = value.strip()
        if not value or "\x00" in value:
            raise ValueError("请填写有效的博客内容")
        return value

    def content(self):
        # A single-language publication remains readable in every UI language.
        return {
            "slug": self.slug,
            "theme": self.theme,
            "title": [self.title] * 4,
            "description": [self.description] * 4,
            "category": [self.category] * 4,
            "sections": [{"title": [""] * 4, "body": [self.body] * 4}],
        }


@lru_cache(maxsize=256)
def render_body(body):
    # Raw HTML is escaped and unsafe URL schemes are rejected by the parser.
    return MarkdownIt("commonmark", {"html": False, "breaks": True}).enable(
        ["table", "strikethrough"]
    ).render(body)


def serialize(post):
    sections = [
        {**section, "body_html": [render_body(body) for body in section["body"]]}
        for section in post.content["sections"]
    ]
    return {**post.content, "sections": sections, "slug": post.slug,
            "created_at": as_utc(post.created_at)}


def published_posts(db):
    # This table contains published articles only. Editor drafts stay client-side.
    return [serialize(post) for post in db.scalars(
        select(BlogPost).order_by(BlogPost.created_at.desc(), BlogPost.slug)
    )]


class BlogService(AdminService):
    def router(self):
        router = APIRouter(prefix="/api", tags=["Blog"])

        def posts(db):
            return {"posts": published_posts(db)}

        @router.get("/blog/posts")
        def published():
            with self.factory() as db:
                return posts(db)

        @router.get("/blog/posts/{slug}")
        def detail(slug: str):
            with self.factory() as db:
                post = db.get(BlogPost, slug)
                if not post:
                    raise HTTPException(404, "博客不存在或已删除")
                return {"post": serialize(post)}

        @router.get("/admin/blog/posts")
        def managed(request: Request):
            with service.transaction(self.factory) as db:
                self.require_admin(db, request)
                return posts(db)

        @router.post("/admin/blog/posts", status_code=201)
        def publish(body: PublishInput, request: Request):
            with service.transaction(self.factory) as db:
                actor = self.require_admin(db, request)
                lock_token(db, "blog:" + body.slug)
                content = body.content()
                existing = db.get(BlogPost, body.slug)
                if existing:
                    if existing.author_user_id == actor.id and existing.content == content:
                        return {"post": serialize(existing)}
                    raise HTTPException(409, "此文章地址已被使用，请更换地址")
                post = BlogPost(slug=body.slug, content=content, author_user_id=actor.id)
                db.add(post)
                db.flush()
                return {"post": serialize(post)}

        @router.delete("/admin/blog/posts/{slug}")
        def delete(slug: str, request: Request):
            with service.transaction(self.factory) as db:
                self.require_admin(db, request)
                lock_token(db, "blog:" + slug)
                post = db.get(BlogPost, slug)
                if post:
                    db.delete(post)
                return {"deleted": True}

        return router
