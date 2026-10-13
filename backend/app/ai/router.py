"""Recognize explicit intents locally; ask a small structured router only for ambiguity."""

import re
from typing import Literal

from .prompts.game_designer.router_v1 import SYSTEM_PROMPT
from .schemas import StrictModel


class RoutedMode(StrictModel):
    game_mode: Literal["most_likely", "knows_me", "role_test"]


class GameModeRouter:
    def explicit(self, prompt):
        lowered = prompt.casefold()
        role = bool(
            re.search(
                r"分别.{0,8}(角色|定位)|什么角色|角色测试|团队角色|各自.{0,6}(角色|分工)|role_test",
                prompt,
            )
        )
        knows = bool(
            re.search(
                r"谁更了解谁|更了解(我|你|她|他|对方|彼此)|了解(程度|对方|彼此)|了解谁|knows_me",
                prompt,
            )
        )
        vote = bool(
            re.search(
                r"谁最|谁更容易|most_likely|most likely|最も|一番|最有可能|누가.*(?:가장|제일)|가장.*그럴",
                lowered,
            )
        )
        role = role or bool(re.search(r"\brole[s]?\b|役割|ポジション|역할", lowered))
        knows = knows or bool(
            re.search(
                r"know.*(?:me|each other)|who knows|お互い.*知|どれだけ.*知|서로.*알|얼마나.*알",
                lowered,
            )
        )
        candidates = [
            mode
            for mode, matched in (
                ("role_test", role),
                ("knows_me", knows),
                ("most_likely", vote),
            )
            if matched
        ]
        if len(candidates) > 1 or re.search(
            r"(?:不想|不要|不是|别做).{0,10}(?:角色|了解|投票|谁最|most_likely|knows_me|role_test)|而是",
            prompt,
        ):
            return None
        if candidates:
            return candidates[0]
        if re.search(r"默契|匹配|了解|定位|分工|角色", prompt):
            return None
        return "most_likely"

    async def route(self, prompt, provider, language="zh-CN"):
        explicit = self.explicit(prompt)
        if explicit and (
            language == "zh-CN"
            or explicit != "most_likely"
            or re.search(r"谁最|谁更容易|most_likely", prompt)
        ):
            return explicit
        response = await provider.generate(
            SYSTEM_PROMPT,
            {
                "user_prompt": prompt,
                **({"output_language": language} if language != "zh-CN" else {}),
            },
            RoutedMode.model_json_schema(),
        )
        return RoutedMode.model_validate(response.data).game_mode
