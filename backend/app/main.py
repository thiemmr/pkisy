import asyncio
import os
import secrets
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Literal
from uuid import UUID

from fastapi import (
    FastAPI,
    Header,
    HTTPException,
    Request,
    Response,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.gzip import GZipMiddleware
from pydantic import BaseModel, Field, field_validator, model_validator
from redis.exceptions import RedisError
from sqlalchemy import select, text
from sqlalchemy.exc import SQLAlchemyError
from starlette.concurrency import run_in_threadpool

from . import billing, service
from .admin import AdminService
from .analytics import AnalyticsService
from .ai.analyst import ResultAnalyst
from .ai.designer import DesignerError, GameDesigner
from .ai.drafts import DraftError, DraftStore
from .ai.provider import create_provider
from .ai.schemas import (
    DraftGame,
    GameCreateInput,
    GenerationRequest,
    Language,
    StrictModel,
    Token,
    generated_question,
    parse_game,
)
from .analysis_jobs import AnalysisJobs, analysis_for
from .auth import Identity
from .blog import BlogService
from .blog_seo import BlogSeo
from .catalog import game_modes
from .config import AISettings, RequestSecuritySettings
from .creem_billing import CreemBilling
from .database import SessionLocal, engine
from .feedback import FeedbackService
from .games import game_snapshot, save_game
from .migrations import migrate
from .models import Game, Participant, ResultEvent, Room
from .paddle_billing import PaddleBilling
from .realtime import Realtime
from .results import analysis_snapshot, result_snapshot


class JoinInput(StrictModel):
    nickname: str = Field(min_length=1, max_length=20)
    session_token: str | None = Field(
        default=None, min_length=32, max_length=128, pattern=r"^[A-Za-z0-9_-]+$"
    )

    @field_validator("nickname")
    @classmethod
    def nickname_valid(cls, value):
        value = value.strip()
        if not value or any(ord(c) < 32 for c in value):
            raise ValueError("昵称不能为空或包含控制字符")
        return value


class CreateInput(JoinInput):
    title: str | None = Field(default=None, min_length=1, max_length=60)
    game_mode: str = "most_likely"
    language: Language = "zh-CN"
    game_id: str | None = None
    game_token: Token | None = None

    @field_validator("title")
    @classmethod
    def title_valid(cls, value):
        if value is None:
            return value
        value = value.strip()
        if not value or any(ord(c) < 32 for c in value):
            raise ValueError("游戏名称不能为空或包含控制字符")
        return value

    @model_validator(mode="after")
    def creation_source(self):
        if self.game_id:
            if not self.game_token:
                raise ValueError("按游戏创建房间需要 game_token")
        elif self.title is None:
            raise ValueError("创建内置游戏需要 title")
        return self


class AnswerInput(StrictModel):
    question_id: str = Field(min_length=1, max_length=36)
    target_participant_id: str | None = Field(default=None, max_length=36)
    subject_participant_id: str | None = Field(default=None, max_length=36)
    selected_option_id: str | None = Field(default=None, max_length=16)
    answer_type: (
        Literal[
            "player_vote",
            "self_choice",
            "guess_choice",
            "single_choice",
            "scenario_choice",
        ]
        | None
    ) = None


class EventInput(BaseModel):
    event_id: UUID
    event_type: Literal[
        "result_viewed", "share_opened", "share_text_copied", "same_game_created"
    ]


def bearer(authorization):
    return (
        authorization[7:]
        if authorization and authorization.startswith("Bearer ")
        else None
    )


def create_app(
    db_engine=engine,
    factory=SessionLocal,
    redis_url=None,
    static_dir=None,
    designer=None,
    analyst=None,
    identity=None,
    feedback=None,
    payments=None,
):
    hub = Realtime(redis_url)
    settings = AISettings.from_env()
    request_security = RequestSecuritySettings.from_env()
    provider = (
        create_provider(settings) if designer is None or analyst is None else None
    )
    if designer is None:
        designer = GameDesigner(
            provider,
            DraftStore(factory),
            settings.total_timeout_seconds,
        )
    if analyst is None:
        analyst = ResultAnalyst(
            provider,
            float(os.getenv("AI_ANALYSIS_TIMEOUT_SECONDS", "60")),
        )

    async def finish(room_id):
        with service.transaction(factory) as db:
            room = service.room_for(db, room_id, lock=True)
            changed = service.calculate_room(db, room)
            state = service.snapshot(db, room)
        if changed:
            await emit(
                room_id,
                "game_analyzing" if state["status"] == "ANALYZING" else "game_finished",
                state,
            )
            if state["status"] == "ANALYZING":
                jobs.schedule(room_id)

    @asynccontextmanager
    async def lifespan(app):
        migrate(db_engine)
        await hub.start()
        # Recover a committed calculation after a process restart.
        with factory() as db:
            unfinished = list(
                db.scalars(select(Room.id).where(Room.status == "CALCULATING"))
            )
        for room_id in unfinished:
            await finish(room_id)
        await jobs.start()
        await feedback.start()
        yield
        await feedback.close()
        await jobs.close()
        await designer.close()
        await hub.close()

    app = FastAPI(title="谁最可能 · MVP", lifespan=lifespan)
    app.add_middleware(GZipMiddleware, minimum_size=1000, compresslevel=5)

    @app.exception_handler(RequestValidationError)
    async def auth_validation_error(request, exc):
        if request.url.path in {
            "/api/auth/login",
            "/api/auth/request-code",
            "/api/auth/verify-code",
            "/api/auth/reset-password",
        }:
            return JSONResponse(
                status_code=422,
                content={
                    "detail": [
                        {key: error[key] for key in ("type", "loc", "msg")}
                        for error in exc.errors()
                    ]
                },
            )
        return await request_validation_exception_handler(request, exc)

    app.state.hub = hub
    app.state.designer = designer
    identity = identity or Identity(factory)
    app.state.identity = identity
    app.include_router(identity.router())
    app.include_router(AdminService(factory, identity).router())
    app.include_router(AnalyticsService(factory, identity).router())
    app.include_router(BlogService(factory, identity).router())
    feedback = feedback or FeedbackService(factory, identity)
    app.state.feedback = feedback
    app.include_router(feedback.router())
    provider = os.getenv("BILLING_PROVIDER", "paddle").strip().lower()
    if provider not in {"paddle", "creem"}:
        raise ValueError("BILLING_PROVIDER must be paddle or creem")
    payments = payments or (
        CreemBilling(factory, identity)
        if provider == "creem"
        else PaddleBilling(factory, identity)
    )
    app.state.payments = payments
    app.include_router(payments.router())

    @app.middleware("http")
    async def cookie_request_security(request: Request, call_next):
        if request.method not in {"GET", "HEAD", "OPTIONS"}:
            allowed = set(request_security.allowed_origins)
            if request.url.hostname in {"localhost", "127.0.0.1"}:
                allowed.add(f"{request.url.scheme}://{request.url.netloc}")
            origin = request.headers.get("origin")
            if request.headers.get("sec-fetch-site") == "cross-site" or (
                origin and origin not in allowed
            ):
                return JSONResponse({"detail": "请求来源不允许"}, status_code=403)
        response = await call_next(request)
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        elif request.url.path.startswith("/assets/") and response.status_code == 200:
            # Vite asset filenames contain content hashes; HTML stays revalidated.
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        if response.headers.get("content-type", "").startswith("text/html"):
            path = request.url.path
            if path not in {"/", "/blog", "/price", "/terms", "/privacy", "/refund"} and not path.startswith("/blog/"):
                response.headers["X-Robots-Tag"] = "noindex"
        return response

    async def emit(room_id, event_type, state, participant_id=None):
        await hub.publish(
            room_id,
            {
                "type": event_type,
                "room_id": room_id,
                "version": state["version"],
                "participant_id": participant_id,
                "room": state,
            },
        )

    jobs = AnalysisJobs(factory, analyst, emit)
    app.state.analysis_jobs = jobs

    def database_health():
        try:
            with factory() as db:
                db.execute(text("SELECT 1"))
            return True
        except SQLAlchemyError:
            return False

    @app.get("/health", include_in_schema=False)
    @app.get("/api/health")
    async def health():
        # Keep blocking SQL work off the event loop. Health probes never call
        # paid AI or email services; ai_configured is configuration metadata.
        database_ok = await run_in_threadpool(database_health)
        checks = {"database": "ok" if database_ok else "error"}
        redis_ok = True
        if hub.redis is not None:
            try:
                redis_ok = bool(await asyncio.wait_for(hub.redis.ping(), timeout=1))
            except (RedisError, OSError, TimeoutError):
                redis_ok = False
            checks["redis"] = "ok" if redis_ok else "error"
        else:
            checks["redis"] = "not_configured"
        healthy = database_ok and redis_ok
        return JSONResponse(
            {
                "status": "ok" if healthy else "error",
                "database": db_engine.dialect.name,
                "realtime": "redis" if hub.redis is not None else "single_process",
                "ai_configured": designer.provider.configured,
                "checks": checks,
            },
            status_code=200 if healthy else 503,
            headers={"Cache-Control": "no-store"},
        )

    @app.get("/api/game-modes")
    def available_game_modes():
        return game_modes()

    @app.post("/api/ai/games/generate", response_model=DraftGame)
    async def generate_game(
        body: GenerationRequest, request: Request, response: Response
    ):
        with service.transaction(factory) as db:
            user, guest = identity.ensure(db, request, response)
            billing.require_creation_credit(db, user, guest)
        try:
            return await designer.generate(body)
        except DesignerError as e:
            raise HTTPException(
                e.status,
                detail=e.message,
                headers={"X-Request-ID": str(body.request_id), "X-Error-Code": e.code},
            ) from None

    @app.post("/api/games", status_code=201)
    def create_game(body: GameCreateInput, request: Request, response: Response):
        with service.transaction(factory) as db:
            user, guest = identity.ensure(db, request, response)
            game = save_game(db, body)
            identity.owner(game, user, guest)
            return game_snapshot(db, game)

    @app.get("/api/ai/games/drafts/{draft_id}", response_model=DraftGame)
    def get_draft(draft_id: str, authorization: Annotated[str | None, Header()] = None):
        try:
            return designer.drafts.retrieve(draft_id, bearer(authorization) or "")
        except DraftError as e:
            raise HTTPException(422, str(e)) from None

    @app.post("/api/rooms", status_code=201)
    async def create(body: CreateInput, request: Request, response: Response):
        token = body.session_token or secrets.token_urlsafe(32)
        with service.transaction(factory) as db:
            user, guest = identity.ensure(db, request, response)
            prior = db.scalar(
                select(Participant.id).where(
                    Participant.token_hash == service.token_hash(token)
                )
            )
            room, participant = service.create_room(
                db,
                body.title,
                body.nickname,
                body.game_mode,
                token,
                body.game_id,
                body.game_token,
                body.language,
            )
            identity.attach(db, participant, user, guest)
            billing.charge_room(db, room, user, guest, legacy=bool(prior))
            state = service.snapshot(db, room, participant)
            identity.room_cookie(response, room.id, token)
        return {"room": state, "session_token": token}

    @app.get("/api/rooms/{room_id}")
    def get_room(
        room_id: str,
        request: Request,
        authorization: Annotated[str | None, Header()] = None,
    ):
        with service.transaction(factory) as db:
            room = service.room_for(db, room_id, lock=True)
            p = identity.participant(
                db, room_id, request, authorization, required=False
            )
            return service.snapshot(db, room, p)

    @app.post("/api/rooms/{room_id}/participants", status_code=201)
    async def join(room_id: str, body: JoinInput, request: Request, response: Response):
        token = body.session_token or secrets.token_urlsafe(32)
        with service.transaction(factory) as db:
            user, guest = identity.ensure(db, request, response)
            room = service.room_for(db, room_id, lock=True)
            p, changed = service.join_room(db, room, body.nickname, token)
            identity.attach(db, p, user, guest)
            identity.room_cookie(response, room_id, token)
            public = service.snapshot(db, room)
            state = service.snapshot(db, room, p)
        if changed:
            await emit(room_id, "participant_joined", public, p.id)
        return {"room": state, "session_token": token}

    @app.post("/api/rooms/{room_id}/leave")
    async def leave(
        room_id: str,
        request: Request,
        authorization: Annotated[str | None, Header()] = None,
    ):
        with service.transaction(factory) as db:
            room = service.room_for(db, room_id, lock=True)
            p = identity.participant(db, room_id, request, authorization)
            changed = service.leave_room(db, room, p)
            state = service.snapshot(db, room)
        if changed:
            await emit(
                room_id,
                "game_ended" if state["status"] == "CANCELLED" else "participant_left",
                state,
                p.id,
            )
        return state

    @app.post("/api/rooms/{room_id}/start")
    async def start(
        room_id: str,
        request: Request,
        authorization: Annotated[str | None, Header()] = None,
    ):
        with service.transaction(factory) as db:
            room = service.room_for(db, room_id, lock=True)
            p = identity.participant(db, room_id, request, authorization)
            service.start_room(db, room, p)
            state = service.snapshot(db, room)
            own = service.snapshot(db, room, p)
        await emit(room_id, "game_started", state, p.id)
        return own

    @app.post("/api/rooms/{room_id}/answers")
    async def answer(
        room_id: str,
        body: AnswerInput,
        request: Request,
        authorization: Annotated[str | None, Header()] = None,
    ):
        with service.transaction(factory) as db:
            room = service.room_for(db, room_id, lock=True)
            p = identity.participant(db, room_id, request, authorization)
            events = service.submit_answer(db, room, p, payload=body.model_dump())
            public = service.snapshot(db, room)
            state = service.snapshot(db, room, p)
        for event_type in events:
            await emit(room_id, event_type, public, p.id)
        if public["status"] == "CALCULATING":
            await finish(room_id)
            with service.transaction(factory) as db:
                state = service.snapshot(
                    db,
                    service.room_for(db, room_id, lock=True),
                    identity.participant(db, room_id, request, authorization),
                )
        return state

    @app.get("/api/rooms/{room_id}/result")
    def result(
        room_id: str,
        request: Request,
        authorization: Annotated[str | None, Header()] = None,
    ):
        with service.transaction(factory) as db:
            room = service.room_for(db, room_id, lock=True)
            participant = identity.participant(db, room_id, request, authorization)
            data = result_snapshot(db, room)
            if room.status not in {"ANALYZING", "FINISHED"} or not data:
                raise HTTPException(409, "大家还在答题，结果尚未生成")
            data["saved_to_account"] = participant.user_id is not None
            return data

    @app.get("/api/rooms/{room_id}/share")
    def shared_result(room_id: str):
        with service.transaction(factory) as db:
            room = service.room_for(db, room_id, lock=True)
            data = result_snapshot(db, room, public=True)
            if room.status not in {"ANALYZING", "FINISHED"} or not data:
                raise HTTPException(409, "这局结果尚未生成")
            return data

    @app.post("/api/rooms/{room_id}/remix")
    def remix(room_id: str):
        with factory() as db:
            room = service.room_for(db, room_id)
            if room.status != "FINISHED":
                raise HTTPException(409, "结果尚未揭晓")
            game = db.get(Game, room.game_id)
            if game.source_type != "ai":
                return {"classic_title": game.title}
            questions = service.questions_for(db, room)
            content = parse_game(
                {
                    "title": game.title,
                    "description": game.description,
                    "game_mode": game.game_mode,
                    "config": game.config or {},
                    "theme": game.theme or "朋友聚会",
                    "relationship": game.relationship,
                    "tone": game.tone or "friendly",
                    "question_count": len(questions),
                    "questions": [generated_question(q) for q in questions],
                    "adaptation_note": None,
                }
            )
            model = game.ai_model
            language = game.language
        draft = designer.drafts.issue(
            content,
            f"同款游戏：{content.title}",
            model or "saved-game",
            str(UUID(int=0)),
            [],
            language,
        )
        return {
            "draft": draft,
            "prompt": f"同款游戏：{content.title}",
            "source_room_id": room_id,
        }

    @app.post("/api/rooms/{room_id}/events", status_code=202)
    def record_result_event(room_id: str, body: EventInput):
        with service.transaction(factory) as db:
            room = service.room_for(db, room_id, lock=True)
            if room.status not in {"ANALYZING", "FINISHED"}:
                raise HTTPException(409, "结果尚未生成")
            if db.get(ResultEvent, str(body.event_id)) is None:
                db.add(
                    ResultEvent(
                        id=str(body.event_id),
                        room_id=room_id,
                        event_type=body.event_type,
                    )
                )
        return {"accepted": True}

    @app.get("/api/rooms/{room_id}/analysis")
    def get_analysis(
        room_id: str,
        request: Request,
        authorization: Annotated[str | None, Header()] = None,
    ):
        with factory() as db:
            room = service.room_for(db, room_id)
            identity.participant(db, room_id, request, authorization)
            return analysis_snapshot(
                db,
                room_id,
                language=db.get(Game, room.game_id).language,
            )

    @app.post("/api/rooms/{room_id}/analysis/retry", status_code=202)
    async def retry_analysis(
        room_id: str,
        request: Request,
        authorization: Annotated[str | None, Header()] = None,
    ):
        with service.transaction(factory) as db:
            room = service.room_for(db, room_id, lock=True)
            identity.participant(db, room_id, request, authorization)
            job = analysis_for(db, room_id)
            if job is None:
                if not service.prepare_analysis_upgrade(db, room):
                    raise HTTPException(409, "这局没有可重试的分析，请创建新游戏")
                job = analysis_for(db, room_id)
            if job.status == "failed":
                job.status, job.error_code = "pending", None
                room.status = "ANALYZING"
                room.version += 1
            state = service.snapshot(db, room)
            status = job.status
        if status == "pending":
            await emit(room_id, "game_analyzing", state)
            jobs.schedule(room_id)
        return {"status": status}

    @app.websocket("/ws/rooms/{room_id}")
    async def websocket(ws: WebSocket, room_id: str):
        with service.transaction(factory) as db:
            try:
                state = service.snapshot(db, service.room_for(db, room_id, lock=True))
            except HTTPException:
                await ws.close(code=4404)
                return
        await ws.accept()
        hub.connections[room_id].add(ws)
        try:
            await hub.send(
                ws,
                {
                    "type": "room_snapshot",
                    "room_id": room_id,
                    "version": state["version"],
                    "room": state,
                },
            )
            while True:
                message = await ws.receive_text()
                if message == "ping":
                    await hub.send(ws, {"type": "pong"})
        except (TimeoutError, WebSocketDisconnect, RuntimeError):
            pass
        finally:
            hub.disconnect(room_id, ws)

    directory = Path(
        static_dir or Path(__file__).resolve().parents[2] / "frontend" / "dist"
    )
    blog_seo = BlogSeo(directory, factory)

    @app.get("/blog", include_in_schema=False)
    def blog_index():
        return blog_seo.page()

    @app.get("/blog/{slug}", include_in_schema=False)
    def blog_article(slug: str):
        return blog_seo.page(slug)

    @app.get("/blog/", include_in_schema=False)
    def blog_index_slash():
        return RedirectResponse("/blog", status_code=308)

    @app.get("/blog/{slug}/", include_in_schema=False)
    def blog_article_slash(slug: str):
        from urllib.parse import quote
        return RedirectResponse("/blog/" + quote(slug, safe=""), status_code=308)

    # These must never fall through to the SPA, including before a first build.
    @app.get("/sitemap.xml", include_in_schema=False)
    def sitemap():
        if blog_seo.templates is not None:
            return blog_seo.sitemap()
        file = directory / "sitemap.xml"
        if not file.is_file():
            raise HTTPException(404)
        return FileResponse(file, media_type="application/xml")

    @app.get("/robots.txt", include_in_schema=False)
    def robots():
        file = directory / "robots.txt"
        if not file.is_file():
            raise HTTPException(404)
        return FileResponse(file, media_type="text/plain")

    if directory.is_dir():
        app.mount("/assets", StaticFiles(directory=directory / "assets"), name="assets")

        @app.get("/{path:path}", include_in_schema=False)
        def frontend(path: str):
            if path.startswith("blog/"):
                raise HTTPException(404, headers={"X-Robots-Tag": "noindex"})
            if path.startswith(("api/", "ws/")):
                raise HTTPException(404)
            if path == "price":
                price = directory / "price.html"
                if not price.is_file():
                    raise HTTPException(503, "Price prerender missing; rebuild the frontend")
                return FileResponse(price, media_type="text/html")
            if not path:
                home = directory / "home.html"
                if not home.is_file():
                    raise HTTPException(503, "Frontend prerender missing; rebuild the frontend")
                return FileResponse(home, media_type="text/html")
            file = directory / path
            if path in {"favicon.svg"} and file.is_file():
                return FileResponse(file)
            return FileResponse(directory / "index.html")

    return app


app = create_app(redis_url=os.getenv("REDIS_URL"))
