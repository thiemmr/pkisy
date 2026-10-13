"""Six live generation benchmarks, with process-local experimental limits only.

Run: .venv/Scripts/python.exe scripts/generation_benchmark.py
Credentials stay inside app.config/provider.
No application database, room, billing, or production source is modified.
"""

import asyncio
import copy
import dataclasses
import json
import sys
import time
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace
from typing import Literal
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

import httpx
from pydantic import create_model

from app.ai import designer as designer_module
from app.ai.designer import GameDesigner
from app.ai.provider import OpenAICompatibleProvider
from app.ai.schemas import GENERATION_MODELS, GenerationRequest
from app.config import AISettings


OUT = ROOT / "artifacts" / "generation-benchmark-2026-10-01"
MODE_NAMES = {
    "most_likely": "谁最可能",
    "knows_me": "谁更了解谁",
    "role_test": "主题角色测试",
}


def field(model, name, annotation=None, **bounds):
    info = copy.deepcopy(model.model_fields[name])
    for index, metadata in enumerate(info.metadata):
        updates = {key: value for key, value in bounds.items() if hasattr(metadata, key)}
        if updates:
            info.metadata[index] = dataclasses.replace(metadata, **updates)
    return annotation or info.annotation, info


def experimental_model(mode):
    base = GENERATION_MODELS[mode]
    question = base.model_fields["questions"].annotation.__args__[0]
    question = create_model(
        question.__name__ + "Benchmark18",
        __base__=question,
        order=field(question, "order", le=18),
    )
    config = base.model_fields["config"].annotation
    if mode == "knows_me":
        config = create_model(
            "KnowsMeBenchmark20Config", __base__=config,
            required_players=field(config, "required_players", Literal[20]),
        )
    else:
        config = create_model(
            config.__name__ + "Benchmark20", __base__=config,
            max_players=field(config, "max_players", le=20),
        )
    return create_model(
        base.__name__ + "Benchmark18", __base__=base,
        config=field(base, "config", config),
        question_count=field(base, "question_count", le=18),
        questions=field(base, "questions", list[question], max_length=18),
    )


class MeteredTransport(httpx.AsyncBaseTransport):
    def __init__(self, entry):
        self.inner = httpx.AsyncHTTPTransport()
        self.entry = entry

    async def handle_async_request(self, request):
        started = time.perf_counter()
        response = await self.inner.handle_async_request(request)
        await response.aread()
        self.entry["http_seconds"] = round(time.perf_counter() - started, 3)
        self.entry["http_status"] = response.status_code
        try:
            body = response.json()
            self.entry["usage"] = body.get("usage")
            self.entry["response_status"] = body.get("status")
            self.entry["incomplete_details"] = body.get("incomplete_details")
            self.entry["response_model"] = body.get("model")
        except (ValueError, AttributeError):
            pass
        return response

    async def aclose(self):
        await self.inner.aclose()


class MeteredProvider(OpenAICompatibleProvider):
    def __init__(self, settings, record):
        super().__init__(settings)
        self.record = record

    async def generate(self, system_prompt, standard_input, schema):
        entry = {"call": len(self.record["calls"]) + 1}
        self.record["calls"].append(entry)
        self.transport = MeteredTransport(entry)
        if self.record["experimental"]:
            standard_input = copy.deepcopy(standard_input)
            standard_input["max_question_count"] = 18
            mode = self.record["mode"]
            if mode == "most_likely":
                system_prompt = system_prompt.replace("限制6～12题", "限制6～18题")
                system_prompt = system_prompt.replace("max_players默认6，可以根据需要最多8", "max_players默认6，可以根据需要最多20；本次max_players=20")
            elif mode == "knows_me":
                system_prompt = system_prompt.replace("双人「谁更了解谁」", "多人实验版「谁更了解谁」")
                system_prompt = system_prompt.replace("恰好两人", "本次20人")
                system_prompt = system_prompt.replace("允许8～10题", "允许8～18题")
                system_prompt = system_prompt.replace("required_players=2", "required_players=20")
                system_prompt += "\n本次仅生成共同使用的题目库，暂不设计多人配对或猜测分配机制。"
            else:
                system_prompt = system_prompt.replace("允许8～12题", "允许8～18题")
                system_prompt = system_prompt.replace("max_players默认8", "max_players默认8，最多20；本次max_players=20")
        entry["system_prompt"] = system_prompt
        entry["standard_input"] = copy.deepcopy(standard_input)
        entry["schema"] = schema
        started = time.perf_counter()
        try:
            response = await super().generate(system_prompt, standard_input, schema)
            entry["input_tokens"] = response.input_tokens
            entry["output_tokens"] = response.output_tokens
            entry["data"] = response.data
            return response
        except Exception as exc:
            entry["error"] = getattr(exc, "code", type(exc).__name__)
            raise
        finally:
            entry["elapsed_seconds"] = round(time.perf_counter() - started, 3)


class MemoryDrafts:
    def reserve_regeneration(self, request):
        return [], None

    def issue(self, game, *args):
        return SimpleNamespace(game=game, draft_id="benchmark", draft_token="benchmark")


def usage_totals(calls):
    inputs, outputs = [], []
    for call in calls:
        usage = call.get("usage") or {}
        inputs.append(usage.get("input_tokens", usage.get("prompt_tokens", call.get("input_tokens"))))
        outputs.append(usage.get("output_tokens", usage.get("completion_tokens", call.get("output_tokens"))))
    input_total = sum(inputs) if inputs and all(type(v) is int for v in inputs) else None
    output_total = sum(outputs) if outputs and all(type(v) is int for v in outputs) else None
    return {
        "input_tokens": input_total,
        "output_tokens": output_total,
        "total_tokens": input_total + output_total if input_total is not None and output_total is not None else None,
    }


def save(records, settings):
    document = {
        "date": "2026-10-01", "timezone": "Asia/Shanghai",
        "model": settings.model, "api_style": settings.api_style,
        "provider_timeout_seconds": settings.timeout_seconds,
        "designer_timeout_seconds": settings.total_timeout_seconds,
        "max_output_tokens": 8192,
        "method": "Sequential; one generation operation per case, existing automatic repair at most once; explicit local mode routing; in-memory drafts; exact production limits for 2/10, process-local experimental limits for 20/18. No gameplay/analysis calls.",
        "records": records,
    }
    (OUT / "results.json").write_text(json.dumps(document, ensure_ascii=False, indent=2), encoding="utf-8")
    rows = []
    for record in records:
        rows.append({key: record.get(key) for key in (
            "mode", "players", "requested_questions", "actual_questions", "actual_player_capacity",
            "status", "elapsed_seconds", "input_tokens", "output_tokens", "total_tokens", "api_calls",
            "error", "experimental",
        )})
    (OUT / "summary.json").write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf-8")


async def main():
    settings = AISettings.from_env()
    if not settings.api_key or not settings.model:
        raise SystemExit("AI provider is not configured")
    OUT.mkdir(parents=True, exist_ok=True)
    records = []
    for mode in MODE_NAMES:
        for players, count in ((2, 10), (20, 18)):
            record = {
                "mode": mode, "mode_name": MODE_NAMES[mode], "players": players,
                "requested_questions": count, "experimental": players == 20,
                "started_at": datetime.now(ZoneInfo("Asia/Shanghai")).isoformat(), "calls": [],
            }
            provider = MeteredProvider(settings, record)
            original = designer_module.GENERATION_MODELS[mode]
            if record["experimental"]:
                designer_module.GENERATION_MODELS[mode] = experimental_model(mode)
            prompt = f"我们是{players}位熟悉的朋友，准备周末一起旅行。请生成{count}道{MODE_NAMES[mode]}题目，适配{players}人，氛围轻松友好，覆盖旅行计划、吃饭、住宿和突发情况。"
            request = GenerationRequest(user_prompt=prompt, language="zh-CN")
            record["user_prompt"] = prompt
            engine = GameDesigner(provider, MemoryDrafts(), total_timeout=settings.total_timeout_seconds)
            print(json.dumps({"event": "start", "mode": mode, "players": players, "questions": count}, ensure_ascii=False), flush=True)
            started = time.perf_counter()
            try:
                draft = await engine.generate(request)
                game = draft.game
                record["actual_questions"] = len(game.questions)
                record["actual_player_capacity"] = getattr(game.config, "required_players", getattr(game.config, "max_players", None))
                record["status"] = "success" if len(game.questions) == count and record["actual_player_capacity"] >= players else "request_mismatch"
                record["game"] = game.model_dump(mode="json")
            except Exception as exc:
                record["status"] = "failed"
                record["error"] = getattr(exc, "code", type(exc).__name__)
            finally:
                record["elapsed_seconds"] = round(time.perf_counter() - started, 3)
                record.update(usage_totals(record["calls"]))
                record["api_calls"] = len(record["calls"])
                designer_module.GENERATION_MODELS[mode] = original
                await engine.close()
            records.append(record)
            save(records, settings)
            print(json.dumps({key: value for key, value in record.items() if key not in ("calls", "game", "user_prompt")}, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    asyncio.run(main())
