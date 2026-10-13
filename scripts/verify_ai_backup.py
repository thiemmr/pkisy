"""Opt-in live backup verification with synthetic players and no database writes.

Run: .venv/Scripts/python.exe scripts/verify_ai_backup.py --run
Only the backup receives real model requests; primary HTTP 503 is simulated.
"""

import argparse
import asyncio
import json
import sys
import time
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4
from zoneinfo import ZoneInfo

import httpx
from pydantic import ValidationError

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.ai.analyst import AnalysisValidationError, ResultAnalyst
from app.ai.designer import DesignerError, GameDesigner
from app.ai.provider import InvalidStructuredOutput, ProviderError, create_provider
from app.ai.schemas import GENERATION_MODELS, GenerationRequest, stored_question
from app.game_modes import registry
from app.game_modes.base import GameContext
from app.models import Answer, Game, Participant, Question


PROMPTS = {
    "most_likely": "我们四个朋友聚会，玩谁最可能，主题是旅行趣事，轻松友好，请生成8道题。",
    "knows_me": "我和朋友两个人想看看谁更了解谁，主题是日常偏好，轻松友好，请生成8道题。",
    "role_test": "我们四个朋友一起筹备旅行，做角色测试，看看各自是什么角色，轻松友好，请生成8道题。",
}


class MemoryDrafts:
    def reserve_regeneration(self, request):
        return [], None

    def issue(self, game, prompt, model, *args):
        return SimpleNamespace(game=game, model=model)


class MeasuredProvider:
    def __init__(self, inner, calls):
        self.inner, self.calls = inner, calls
        self.configured, self.model = inner.configured, inner.model

    async def generate(self, prompt, payload, schema):
        call = {
            "stage": "analysis" if "result_facts" in payload else "generation",
        }
        self.calls.append(call)
        started = time.perf_counter()
        try:
            response = await self.inner.generate(prompt, payload, schema)
            call.update(
                status="success",
                model=response.model,
                input_tokens=response.input_tokens,
                output_tokens=response.output_tokens,
            )
            if "result_facts" not in payload:
                mode = payload.get("supported_modes", [None])[0]
                if mode in GENERATION_MODELS:
                    try:
                        GENERATION_MODELS[mode].model_validate(response.data)
                    except ValidationError as error:
                        call["schema_errors"] = [
                            {"field": ".".join(map(str, e["loc"])), "message": e["msg"]}
                            for e in error.errors(include_input=False)
                        ][:12]
                        if mode == "knows_me":
                            call["configured_categories"] = response.data.get(
                                "config", {}
                            ).get("categories")
                            call["actual_categories"] = sorted(
                                {
                                    q.get("category", "")
                                    for q in response.data.get("questions", [])
                                }
                            )
            return response
        except asyncio.CancelledError:
            call.update(status="cancelled", error="deadline")
            raise
        except Exception as error:
            call.update(
                status="failed", error=getattr(error, "code", type(error).__name__)
            )
            raise
        finally:
            call["seconds"] = round(time.perf_counter() - started, 2)


def build_facts(generated, mode):
    room_id, game_id = str(uuid4()), str(uuid4())
    game = Game(
        id=game_id,
        title=generated.title,
        game_mode=mode,
        config=generated.config.model_dump(),
        theme=generated.theme,
        relationship=generated.relationship,
        tone=generated.tone,
        language="zh-CN",
    )
    count = 2 if mode == "knows_me" else 4
    players = [
        Participant(id=str(uuid4()), nickname=name, room_id=room_id)
        for name in ["小王", "小李", "小张", "小陈"][:count]
    ]
    questions = [
        Question(id=str(uuid4()), game_id=game_id, **stored_question(q))
        for q in generated.questions
    ]
    answers = []
    for pi, player in enumerate(players):
        for qi, question in enumerate(questions):
            values = dict(
                room_id=room_id, question_id=question.id, participant_id=player.id
            )
            if mode == "most_likely":
                target = 0 if qi % 3 == 0 else (pi + qi) % count
                answers.append(
                    Answer(
                        **values,
                        answer_type="player_vote",
                        target_participant_id=players[target].id,
                    )
                )
            elif mode == "role_test":
                option = question.options[(pi + qi) % len(question.options)]["id"]
                answers.append(
                    Answer(
                        **values,
                        answer_type=question.type,
                        subject_participant_id=player.id,
                        selected_option_id=option,
                    )
                )
            else:
                other = players[1 - pi]
                own = question.options[(pi + qi) % len(question.options)]["id"]
                guess_index = (1 - pi + qi) % len(question.options)
                if qi % 3 == pi:
                    guess_index = (guess_index + 1) % len(question.options)
                answers.extend(
                    [
                        Answer(
                            **values,
                            answer_type="self_choice",
                            subject_participant_id=player.id,
                            selected_option_id=own,
                        ),
                        Answer(
                            **values,
                            answer_type="guess_choice",
                            subject_participant_id=other.id,
                            selected_option_id=question.options[guess_index]["id"],
                        ),
                    ]
                )
    handler = registry.get(mode)
    context = GameContext(
        None, SimpleNamespace(id=room_id), game, players, questions, answers
    )
    return handler.build_result_facts(context, handler.calculate_result(context))


async def verify(mode):
    calls, simulated = [], []
    record = {"mode": mode, "calls": calls}
    provider = create_provider()
    if not provider.backup.configured:
        return {**record, "status": "failed", "error": "backup_not_configured"}

    def unavailable(request):
        simulated.append(1)
        return httpx.Response(503, json={"error": {"code": "simulated_unavailable"}})

    provider.primary.transport = httpx.MockTransport(unavailable)
    provider.backup = MeasuredProvider(provider.backup, calls)
    designer = GameDesigner(provider, MemoryDrafts())
    try:
        draft = await designer.generate(
            GenerationRequest(
                request_id=uuid4(),
                user_prompt=PROMPTS[mode],
                language="zh-CN",
            )
        )
        if draft.game.game_mode != mode or draft.game.question_count != 8:
            raise ValueError("unexpected_mode_or_question_count")
        record.update(
            generation_valid=True, question_count=8, generation_model=draft.model
        )
        facts = build_facts(draft.game, mode)
        analysis, response = await ResultAnalyst(provider).analyze(facts)
        record.update(
            status="success",
            analysis_valid=True,
            analysis_model=response.model,
            participant_cards=len(analysis.participant_results),
        )
    except (
        DesignerError,
        ProviderError,
        InvalidStructuredOutput,
        AnalysisValidationError,
        ValueError,
    ) as error:
        record.update(
            status="failed", error=getattr(error, "code", type(error).__name__)
        )
        if isinstance(error, AnalysisValidationError):
            record["validation_reason"] = error.reason[:400]
    finally:
        await designer.close()
        record["simulated_primary_calls"] = len(simulated)
    print(json.dumps(record, ensure_ascii=False), flush=True)
    return record


async def main(modes):
    results = []
    for mode in modes:
        results.append(await verify(mode))
    target = ROOT / "artifacts" / "ai-backup-verification.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists():
        previous = json.loads(target.read_text(encoding="utf-8"))
        results += [
            r for r in previous.get("results", []) if r.get("mode") not in modes
        ]
    report = {
        "verified_at": datetime.now(ZoneInfo("Asia/Shanghai")).isoformat(),
        "primary_failure_simulated": True,
        "application_database_modified": False,
        "results": results,
    }
    target.write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return 0 if all(r["status"] == "success" for r in results) else 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--run", action="store_true", help="Allow real backup API calls"
    )
    parser.add_argument(
        "--modes", nargs="+", choices=list(PROMPTS), default=list(PROMPTS)
    )
    args = parser.parse_args()
    if not args.run:
        parser.error("Pass --run to explicitly enable live API calls")
    raise SystemExit(asyncio.run(main(args.modes)))
