import asyncio
import hashlib
import json
import logging
import re
import time
from collections import OrderedDict

from pydantic import ValidationError

from ..game_limits import DEFAULT_QUESTION_COUNT, MAX_PLAYERS, MAX_QUESTIONS
from ..locales import output_instruction
from .drafts import DraftError, DraftStore
from .prompts.game_designer import knows_me_v1, most_likely_v1, role_test_v1
from .prompts.game_designer_v1 import VERSION
from .provider import InvalidStructuredOutput, LLMProvider, ProviderError
from .router import GameModeRouter
from .schemas import GENERATION_MODELS, GenerationRequest, normalize_question

logger = logging.getLogger("game_designer")
PROMPTS = {
    "most_likely": most_likely_v1.SYSTEM_PROMPT,
    "knows_me": knows_me_v1.SYSTEM_PROMPT,
    "role_test": role_test_v1.SYSTEM_PROMPT,
}


def language_matches(game, language):
    """Reject an obvious wrong-language response so a retry can correct it."""
    display = [game.title, game.description, game.theme]
    for question in game.questions:
        display.append(question.content)
        display.extend(option.text for option in getattr(question, "options", []))
    if language == "en":
        return not any(
            re.search(r"[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]", value)
            for value in display
        )
    if language == "ja":
        return all(re.search(r"[\u3040-\u30ff]", q.content) for q in game.questions)
    if language == "ko":
        return all(re.search(r"[\uac00-\ud7af]", q.content) for q in game.questions)
    return all(re.search(r"[\u3400-\u9fff]", q.content) for q in game.questions)


logger.setLevel(logging.INFO)
if not logger.handlers:
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter("%(message)s"))
    logger.addHandler(handler)


class DesignerError(Exception):
    def __init__(self, message: str, status: int = 502, code="generation_failed"):
        self.message, self.status, self.code = message, status, code
        super().__init__(message)


class GameDesigner:
    def __init__(self, provider: LLMProvider, drafts: DraftStore, total_timeout=100):
        self.provider, self.drafts, self.total_timeout = provider, drafts, total_timeout
        self.inflight = {}
        self.completed = OrderedDict()

    async def generate(self, request: GenerationRequest):
        request_id = str(request.request_id)
        fingerprint = hashlib.sha256(
            json.dumps(
                request.model_dump(mode="json"), sort_keys=True, ensure_ascii=False
            ).encode()
        ).hexdigest()
        cached = self.completed.get(request_id)
        if cached and cached[0] > time.monotonic():
            if cached[1] != fingerprint:
                raise DesignerError(
                    "请求编号已使用，请重新发起生成", 409, "request_conflict"
                )
            try:
                return await asyncio.to_thread(
                    self.drafts.retrieve, cached[2].draft_id, cached[2].draft_token
                )
            except DraftError as e:
                raise DesignerError(str(e), e.status, e.code) from None
        if request_id in self.inflight:
            old_fingerprint, task = self.inflight[request_id]
            if old_fingerprint != fingerprint:
                raise DesignerError(
                    "请求编号已使用，请重新发起生成", 409, "request_conflict"
                )
            return await asyncio.shield(task)
        if len(self.inflight) >= 4:
            raise DesignerError("现在生成的人有点多，请稍后重试", 429, "busy")
        task = asyncio.create_task(self.run(request))
        self.inflight[request_id] = (fingerprint, task)

        def complete(done):
            self.inflight.pop(request_id, None)
            if not done.cancelled() and done.exception() is None:
                self.completed[request_id] = (
                    time.monotonic() + 120,
                    fingerprint,
                    done.result(),
                )
                while len(self.completed) > 64:
                    self.completed.popitem(last=False)

        task.add_done_callback(complete)
        return await asyncio.shield(task)

    async def close(self):
        tasks = [entry[1] for entry in list(self.inflight.values())]
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

    async def run(self, request):
        started = time.monotonic()
        validation_failed = False
        succeeded = False
        count = 0
        error_code = None
        model = self.provider.model
        mode = "most_likely"
        payload = {
            "user_prompt": request.user_prompt,
            "supported_modes": ["most_likely"],
            "default_question_count": DEFAULT_QUESTION_COUNT,
            "min_question_count": 6,
            "max_question_count": MAX_QUESTIONS,
            "language": request.language,
            "avoid_questions": [],
        }
        try:
            payload["avoid_questions"], regeneration_root_id = await asyncio.to_thread(
                self.drafts.reserve_regeneration,
                request,
            )
            if not self.provider.configured:
                raise DesignerError(
                    "AI 生成暂时不可用，可以稍后重试或先玩经典题库",
                    503,
                    "not_configured",
                )
            async with asyncio.timeout(self.total_timeout):
                try:
                    mode = await GameModeRouter().route(
                        request.user_prompt, self.provider, request.language
                    )
                except (ValidationError, InvalidStructuredOutput):
                    raise DesignerError(
                        "这次没能确定合适玩法，请补充想得到的结果再试",
                        code="routing_failed",
                    ) from None
                payload["supported_modes"] = [mode]
                payload["available_modes"] = list(GENERATION_MODELS)
                payload["min_question_count"] = 6 if mode == "most_likely" else 8
                payload["max_question_count"] = MAX_QUESTIONS
                payload["max_player_count"] = 2 if mode == "knows_me" else MAX_PLAYERS
                for attempt in range(2):
                    try:
                        response = await self.provider.generate(
                            PROMPTS[mode] + output_instruction(request.language),
                            payload,
                            GENERATION_MODELS[mode].model_json_schema(),
                        )
                        model = response.model
                        game = GENERATION_MODELS[mode].model_validate(response.data)
                        if not language_matches(game, request.language):
                            raise InvalidStructuredOutput(
                                "标题、简介和题目必须使用所选输出语言"
                            )
                        avoided = {
                            normalize_question(q) for q in payload["avoid_questions"]
                        }
                        if any(
                            normalize_question(q.content) in avoided
                            for q in game.questions
                        ):
                            raise InvalidStructuredOutput(
                                "请更换角度，不能复用 avoid_questions 中的问题"
                            )
                        draft = await asyncio.to_thread(
                            self.drafts.issue,
                            game,
                            request.user_prompt,
                            model,
                            str(request.request_id),
                            payload["avoid_questions"],
                            request.language,
                            regeneration_root_id,
                        )
                        count, succeeded = game.question_count, True
                        return draft
                    except (ValidationError, InvalidStructuredOutput) as e:
                        validation_failed = True
                        if isinstance(e, ValidationError):
                            feedback = "; ".join(
                                f"{'.'.join(map(str, item['loc']))}: {item['msg']}"
                                for item in e.errors(include_input=False)
                            )
                        else:
                            feedback = str(e)
                        payload["validation_feedback"] = feedback[:1800]
                        if attempt == 1:
                            raise DesignerError(
                                "这次生成的题目没有通过校验，再试一次吧",
                                code="validation_failed",
                            ) from None
        except DraftError as e:
            error_code = e.code
            raise DesignerError(str(e), e.status, error_code) from None
        except ProviderError as e:
            error_code = e.code
            if e.code == "timeout":
                raise DesignerError("这次生成超时了，再试一次吧", 504, e.code) from None
            raise DesignerError("这次生成失败了，再试一次。", 502, e.code) from None
        except TimeoutError:
            error_code = "timeout"
            raise DesignerError("这次生成超时了，再试一次吧", 504, "timeout") from None
        except DesignerError as e:
            error_code = e.code
            raise
        finally:
            # Full prompt is stored only on explicit Game confirmation. Ordinary
            # logs retain a correlation hash rather than names/private anecdotes.
            logger.info(
                json.dumps(
                    {
                        "request_id": str(request.request_id),
                        "user_prompt": "[redacted]",
                        "user_prompt_sha256": hashlib.sha256(
                            request.user_prompt.encode()
                        ).hexdigest(),
                        "prompt_length": len(request.user_prompt),
                        "model": model,
                        "generation_version": VERSION
                        if mode == "most_likely"
                        else f"{mode}_designer_v1",
                        "latency_ms": round((time.monotonic() - started) * 1000),
                        "status": "success" if succeeded else "failed",
                        "validation_failed": validation_failed,
                        "question_count": count,
                        "error_code": error_code,
                    },
                    ensure_ascii=False,
                )
            )
