import asyncio
import copy
import json
import logging
import math
import time
from dataclasses import dataclass, replace
from typing import Protocol

import httpx

from ..config import AIFailoverSettings, AISettings
from ..game_limits import MAX_PLAYERS, MAX_QUESTIONS


class ProviderError(Exception):
    def __init__(self, code="provider_failed", *, status_code=None):
        self.code = code
        self.status_code = status_code
        super().__init__(code)


class InvalidStructuredOutput(Exception):
    pass


@dataclass
class ProviderResponse:
    data: dict
    model: str
    input_tokens: int | None = None
    output_tokens: int | None = None


class LLMProvider(Protocol):
    model: str
    configured: bool

    async def generate(
        self, system_prompt: str, standard_input: dict, schema: dict
    ) -> ProviderResponse: ...


def provider_schema(schema, *, retain_bounds=False):
    """Portable strict schema; Pydantic enforces every business bound afterward."""
    schema = copy.deepcopy(schema)

    def transform(node):
        if isinstance(node, dict):
            node.pop("default", None)
            if node.get("type") == "object" and "properties" in node:
                node["required"] = list(node["properties"])
                node["additionalProperties"] = False
            constraints = []
            for key in (
                "minimum",
                "maximum",
                "minLength",
                "maxLength",
                "minItems",
                "maxItems",
            ):
                if key in node and not retain_bounds:
                    constraints.append(f"{key}={node.pop(key)}")
            if constraints:
                node["description"] = (
                    node.get("description", "") + " " + ", ".join(constraints)
                ).strip()
            if "const" in node:
                node["enum"] = [node.pop("const")]
            for value in node.values():
                transform(value)
        elif isinstance(node, list):
            for value in node:
                transform(value)

    transform(schema)
    return schema


class OpenAICompatibleProvider:
    """Native JSON Schema output. No Markdown or JSON-only prompt fallback."""

    def __init__(self, settings: AISettings, transport=None):
        self.qwen_flash = settings.model.startswith("qwen3.8-flash")
        # This endpoint accepts Responses but ignores text.format constraints.
        # Use its native Chat Completions schema support for structured games.
        self.settings = (
            replace(settings, api_style="chat_completions")
            if self.qwen_flash and settings.api_style == "responses"
            else settings
        )
        self.model = settings.model
        self.configured = bool(
            settings.api_key and settings.base_url and settings.model
        )
        self.transport = transport

    async def generate(self, system_prompt, standard_input, schema):
        if not self.configured:
            raise ProviderError("not_configured")
        base = self.settings.base_url.rstrip("/")
        # A 20-question scoring game or 20 personal summaries can exceed 8k.
        # Set the ceiling from the original schema, before provider transforms.
        properties = schema.get("properties", {})
        large_output = (
            properties.get("questions", {}).get("maxItems", 0) >= MAX_QUESTIONS
            or properties.get("participant_results", {}).get("maxItems", 0)
            >= MAX_PLAYERS
        )
        output_tokens = 16384 if large_output else 8192
        format_config = {
            "type": "json_schema",
            "name": schema.get("title", "StructuredResult"),
            "strict": True,
            "schema": provider_schema(schema, retain_bounds=self.qwen_flash),
        }
        if self.settings.api_style == "responses":
            endpoint = base + "/responses"
            body = {
                "model": self.model,
                "max_output_tokens": output_tokens,
                "instructions": system_prompt,
                "input": json.dumps(standard_input, ensure_ascii=False),
                "text": {"format": format_config},
                "stream": False,
                "store": False,
            }
            if self.model.startswith("deepseek-"):
                # DeepSeek otherwise defaults to thinking; short game content
                # benefits from the documented non-thinking mode.
                body["reasoning"] = {"effort": "none"}
        elif self.settings.api_style == "chat_completions":
            endpoint = base + "/chat/completions"
            body = {
                "model": self.model,
                "max_completion_tokens": output_tokens,
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {
                        "role": "user",
                        "content": json.dumps(standard_input, ensure_ascii=False),
                    },
                ],
                "response_format": {
                    "type": "json_schema",
                    "json_schema": {
                        key: value
                        for key, value in format_config.items()
                        if key != "type"
                    },
                },
                "stream": False,
            }
        else:
            raise ProviderError("invalid_configuration")
        if self.qwen_flash:
            # Qwen3.8 Flash defaults to thinking. Short structured game content
            # needs direct output to fit the primary/backup latency budget.
            body["enable_thinking"] = False
        try:
            async with httpx.AsyncClient(
                timeout=self.settings.timeout_seconds, transport=self.transport
            ) as client:
                response = await client.post(
                    endpoint,
                    json=body,
                    headers={"Authorization": f"Bearer {self.settings.api_key}"},
                )
            if not response.is_success:
                raise ProviderError(
                    "rate_limited"
                    if response.status_code == 429
                    else "provider_failed",
                    status_code=response.status_code,
                )
            payload = response.json()
        except httpx.TimeoutException:
            raise ProviderError("timeout") from None
        except httpx.HTTPError:
            raise ProviderError("connection_failed") from None
        except ValueError:
            raise InvalidStructuredOutput("API 返回无效 JSON") from None
        if not isinstance(payload, dict):
            raise InvalidStructuredOutput("API 返回无效结构")
        if self.settings.api_style == "responses":
            if payload.get("status") != "completed":
                raise InvalidStructuredOutput("输出未完整结束")
            texts = []
            output = payload.get("output", [])
            if not isinstance(output, list):
                raise InvalidStructuredOutput("输出消息结构无效")
            for item in output:
                if not isinstance(item, dict) or item.get("type") != "message":
                    continue
                content = item.get("content", [])
                if not isinstance(content, list):
                    raise InvalidStructuredOutput("输出消息结构无效")
                for part in content:
                    if not isinstance(part, dict):
                        raise InvalidStructuredOutput("输出消息结构无效")
                    if part.get("type") == "refusal":
                        raise ProviderError("refused")
                    if part.get("type") == "output_text":
                        texts.append(part.get("text"))
            if len(texts) != 1:
                raise InvalidStructuredOutput("需要单个结构化 JSON 输出")
            output_text = texts[0]
        else:
            choices = payload.get("choices")
            if (
                not isinstance(choices, list)
                or len(choices) != 1
                or not isinstance(choices[0], dict)
            ):
                raise InvalidStructuredOutput("需要单个结构化输出")
            choice = choices[0]
            message = choice.get("message") or {}
            if not isinstance(message, dict):
                raise InvalidStructuredOutput("输出消息结构无效")
            if message.get("refusal"):
                raise ProviderError("refused")
            if choice.get("finish_reason") != "stop":
                raise InvalidStructuredOutput("输出未完整结束")
            output_text = message.get("content")
        try:
            data = json.loads(output_text)
        except (ValueError, TypeError):
            raise InvalidStructuredOutput(
                "结构化输出不可解析，不接受 Markdown"
            ) from None
        if not isinstance(data, dict):
            raise InvalidStructuredOutput("输出必须是 JSON 对象")
        model = payload.get("model", self.model)
        if not isinstance(model, str) or not model or len(model) > 120:
            raise InvalidStructuredOutput("模型标识无效")
        usage = payload.get("usage") or {}
        if not isinstance(usage, dict):
            usage = {}

        def tokens(*keys):
            value = next((usage[k] for k in keys if k in usage), None)
            return value if type(value) is int and value >= 0 else None

        return ProviderResponse(
            data,
            model,
            tokens("input_tokens", "prompt_tokens"),
            tokens("output_tokens", "completion_tokens"),
        )


class FailoverProvider:
    """One primary attempt, then one backup for infrastructure failures only."""

    def __init__(
        self,
        primary: LLMProvider,
        backup: LLMProvider,
        primary_timeout=25,
        backup_timeout=30,
        cooldown=60,
    ):
        for duration in (primary_timeout, backup_timeout):
            if not math.isfinite(duration) or duration <= 0:
                raise ValueError("AI failover timeouts must be positive and finite")
        if not math.isfinite(cooldown) or cooldown < 0:
            raise ValueError("AI failover cooldown must be nonnegative and finite")
        self.primary, self.backup = primary, backup
        self.primary_timeout, self.backup_timeout = primary_timeout, backup_timeout
        self.cooldown = cooldown
        self.primary_retry_at = 0.0
        self.model = primary.model if primary.configured else backup.model
        self.configured = primary.configured or backup.configured

    @staticmethod
    def can_failover(error):
        if error.code in {"timeout", "connection_failed", "rate_limited"}:
            return True
        if error.code != "provider_failed":
            return False
        status = error.status_code
        return (
            status is None or status in {401, 402, 403, 404, 408, 429} or status >= 500
        )

    async def backup_generate(self, system_prompt, standard_input, schema):
        try:
            async with asyncio.timeout(self.backup_timeout):
                return await self.backup.generate(system_prompt, standard_input, schema)
        except TimeoutError:
            raise ProviderError("timeout") from None

    async def generate(self, system_prompt, standard_input, schema):
        if not self.backup.configured:
            # An empty backup changes neither primary timing nor error behavior.
            return await self.primary.generate(system_prompt, standard_input, schema)
        if not self.primary.configured or time.monotonic() < self.primary_retry_at:
            return await self.backup_generate(system_prompt, standard_input, schema)
        try:
            try:
                async with asyncio.timeout(self.primary_timeout):
                    result = await self.primary.generate(
                        system_prompt, standard_input, schema
                    )
            except TimeoutError:
                raise ProviderError("timeout") from None
        except ProviderError as error:
            if not self.can_failover(error):
                raise
            self.primary_retry_at = time.monotonic() + self.cooldown
            # No credentials, URLs, prompts, raw HTTP bodies or player data.
            logging.getLogger("ai_failover").warning(
                "AI primary unavailable; trying backup (code=%s, status=%s)",
                error.code,
                error.status_code,
            )
            return await self.backup_generate(system_prompt, standard_input, schema)
        else:
            self.primary_retry_at = 0.0
            return result


def create_provider(settings=None):
    settings = settings or AISettings.from_env()
    backup_settings = AIFailoverSettings.backup_from_env()
    backup = OpenAICompatibleProvider(backup_settings)
    failover = AIFailoverSettings.from_env()
    return FailoverProvider(
        OpenAICompatibleProvider(settings),
        backup,
        primary_timeout=min(settings.timeout_seconds, failover.primary_timeout_seconds),
        backup_timeout=backup_settings.timeout_seconds,
        cooldown=failover.cooldown_seconds,
    )
