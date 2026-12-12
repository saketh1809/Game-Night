"""Shared game-engine interface.

Every game (Rummy, Sudoku, Ludo, Snakes & Ladders, Taboo) implements
:class:`GameEngine`. The multiplayer room layer only talks to this interface,
so engines know nothing about Socket.IO, Flask or the frontend.

Vocabulary
----------
seat     -- a participant in one game. A seat is controlled either by a room
            member (a human, possibly several local seats per member for
            pass-and-play) or by the engine itself (``is_bot``).
action   -- a request from a seat, e.g. ``{"type": "roll"}``. Engines validate
            every action and raise :class:`GameError` on anything illegal.
event    -- something that happened, used by clients for animation/sound.
            ``Event(name, payload, to)`` where ``to`` is ``None`` (everyone) or
            a seat id (private to that seat).
view     -- the state a given seat is allowed to see (``view_for``). This is
            the *only* way state leaves the engine, which is how private
            information (cards, solutions, secret words) is protected.
"""
from __future__ import annotations

import random
from dataclasses import dataclass, field
from typing import Any


class SecureRandom(random.SystemRandom):
    """OS-entropy RNG (unpredictable dice/shuffles) that survives pickling for
    the Redis room snapshot (SystemRandom itself refuses to pickle)."""

    def __reduce__(self):
        return (SecureRandom, ())


class GameError(Exception):
    """An illegal action. The message is shown to the player."""


@dataclass
class Seat:
    id: str
    name: str
    is_bot: bool = False
    avatar: int = 0
    team: int | None = None
    # Free-form per-game info (e.g. Ludo colour). Must be JSON-serialisable.
    meta: dict = field(default_factory=dict)

    def public(self) -> dict:
        return {'id': self.id, 'name': self.name, 'isBot': self.is_bot,
                'avatar': self.avatar, 'team': self.team, **self.meta}


@dataclass
class Event:
    name: str
    payload: dict
    to: str | None = None          # None = broadcast, otherwise a seat id
    exclude: str | None = None     # broadcast to everyone except this seat


class GameEngine:
    game_type = 'base'
    min_players = 1
    max_players = 1
    supports_bots = False
    # What happens to a seat whose human leaves mid-game: 'bot' | 'forfeit' | 'remove'
    leave_policy = 'forfeit'

    def __init__(self, seats: list[Seat], settings: dict | None = None, rng: random.Random | None = None):
        if not (self.min_players <= len(seats) <= self.max_players):
            raise GameError(f'{self.game_type} needs {self.min_players}-{self.max_players} players.')
        self.seats: list[Seat] = seats
        self.settings = self.clean_settings(settings or {})
        # SystemRandom by default: dice and shuffles must not be predictable.
        self.rng = rng or SecureRandom()
        self.finished = False

    # ---- settings ---------------------------------------------------------
    @classmethod
    def clean_settings(cls, settings: dict) -> dict:
        """Whitelist and clamp settings. Override per game."""
        return {}

    # ---- seats ------------------------------------------------------------
    def seat(self, seat_id: str) -> Seat:
        for s in self.seats:
            if s.id == seat_id:
                return s
        raise GameError('Unknown player.')

    # ---- interface --------------------------------------------------------
    def apply(self, seat_id: str, action: dict, now: float) -> list[Event]:
        raise NotImplementedError

    def tick(self, now: float) -> list[Event]:
        """Advance timers and computer players. Return events (empty if nothing changed)."""
        return []

    def view_for(self, seat_id: str | None) -> dict:
        """State visible to ``seat_id`` (None = spectator)."""
        raise NotImplementedError

    def current_turn(self) -> list[str]:
        """Seat ids that may act right now (empty for simultaneous games)."""
        return []

    def results(self) -> dict | None:
        """When finished: {'rankings': [seat ids best first], 'scores': {...}, 'summary': {...}}."""
        return None

    def on_seat_left(self, seat_id: str, now: float) -> list[Event]:
        """A human left for good. Apply ``leave_policy``."""
        return []

    def on_seat_presence(self, seat_id: str, connected: bool, now: float) -> list[Event]:
        """A human's connection changed (temporary)."""
        return []

    def replace_with_bot(self, seat_id: str) -> None:
        seat = self.seat(seat_id)
        seat.is_bot = True
        if not seat.name.endswith('(CPU)'):
            seat.name = f'{seat.name} (CPU)'


def deadline_ms(ts: float | None) -> int | None:
    return int(ts * 1000) if ts else None
