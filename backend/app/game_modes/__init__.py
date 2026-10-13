from fastapi import HTTPException

from .base import GameContext, GameModeHandler
from .knows_me import KnowsMeHandler
from .most_likely import MostLikelyHandler
from .role_test import RoleTestHandler


class GameModeRegistry:
    def __init__(self, handlers):
        self.handlers = {handler.mode: handler for handler in handlers}

    def get(self, mode):
        if mode not in self.handlers:
            raise HTTPException(422, "暂不支持这个游戏模式")
        return self.handlers[mode]

    def __contains__(self, mode):
        return mode in self.handlers


registry = GameModeRegistry([MostLikelyHandler(), KnowsMeHandler(), RoleTestHandler()])
__all__ = ["GameContext", "GameModeHandler", "GameModeRegistry", "registry"]
