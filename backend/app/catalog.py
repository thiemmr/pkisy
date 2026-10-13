"""Public descriptions of the actual registered game modes; no game contents."""

from .game_modes import registry
from .locales import GAMEPLAY

NAMES = {
    "most_likely": {
        "en": "Who's Most Likely",
        "zh-CN": "谁最可能",
        "ja": "一番ありそうなのは誰？",
        "ko": "누가 가장 그럴까?",
    },
    "knows_me": {
        "en": "Who Knows Whom Best",
        "zh-CN": "谁更了解谁",
        "ja": "お互いをどれだけ知っている？",
        "ko": "누가 서로를 더 잘 알까?",
    },
    "role_test": {
        "en": "Themed Role Test",
        "zh-CN": "主题角色测试",
        "ja": "テーマ別役割テスト",
        "ko": "테마 역할 테스트",
    },
}


def game_modes():
    return {
        "modes": [
            {
                "id": mode,
                "names": NAMES.get(mode, {"en": mode}),
                "descriptions": GAMEPLAY.get(mode, {"zh-CN": handler.gameplay}),
            }
            for mode, handler in registry.handlers.items()
        ]
    }
