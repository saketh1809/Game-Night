"""Snakes and Ladders (100-square board). Server rolls every die."""
from __future__ import annotations

from ..base import Event, GameEngine, GameError, deadline_ms

# Original board layout. Squares are numbered 1..100 boustrophedon
# (row 1 runs left->right, row 2 right->left, ...).
LADDERS = {3: 22, 8: 30, 20: 41, 28: 55, 36: 57, 50: 69, 63: 81, 71: 92}
SNAKES = {27: 7, 39: 18, 47: 26, 62: 43, 74: 53, 88: 67, 95: 75, 99: 78}

BOT_DELAY = 1.1
ANIM_GRACE = 0.6          # pause after a move so clients can animate before the next auto-roll
TURN_SECONDS = 20


def square_to_rc(n: int) -> tuple[int, int]:
    """Square number -> (row from bottom 0..9, column 0..9), alternating rows."""
    if not 1 <= n <= 100:
        raise ValueError(n)
    row = (n - 1) // 10
    col = (n - 1) % 10
    if row % 2 == 1:
        col = 9 - col
    return row, col


def validate_board(ladders=LADDERS, snakes=SNAKES):
    starts = set(ladders) | set(snakes)
    ends = set(ladders.values()) | set(snakes.values())
    assert not (set(ladders) & set(snakes)), 'square has both'
    assert not (starts & ends), 'chained transition'
    assert all(a < b for a, b in ladders.items()), 'ladder goes down'
    assert all(a > b for a, b in snakes.items()), 'snake goes up'
    assert 1 not in starts and 100 not in starts
    return True


validate_board()


class SnakesEngine(GameEngine):
    game_type = 'snakes'
    min_players = 1
    max_players = 4
    supports_bots = True
    leave_policy = 'bot'

    def __init__(self, seats, settings=None, rng=None):
        super().__init__(seats, settings, rng)
        if len(seats) < 2:
            raise GameError('Snakes and Ladders needs 2-4 players (add a computer player).')
        self.positions = {s.id: 0 for s in seats}      # 0 = off the board
        self.turn = 0
        self.finished_order: list[str] = []
        self.sixes = 0
        self.last_roll: dict | None = None
        self.deadline: float | None = None
        self.next_auto = 0.0
        self.roll_count = 0
        self._schedule(0.0)

    @classmethod
    def clean_settings(cls, s):
        return {
            'exactFinish': bool(s.get('exactFinish', True)),
            'sixExtraTurn': bool(s.get('sixExtraTurn', True)),
            'playToEnd': bool(s.get('playToEnd', False)),
            'turnTimer': bool(s.get('turnTimer', True)),
        }

    def current_turn(self):
        return [] if self.finished else [self.seats[self.turn].id]

    def _schedule(self, now, extra=0.0):
        cur = self.seats[self.turn]
        self.next_auto = now + extra + (BOT_DELAY if cur.is_bot else 0)
        self.deadline = (now + extra + TURN_SECONDS) if (not cur.is_bot and self.settings['turnTimer']) else None

    def _advance(self, now, extra_turn):
        if self.finished:
            return
        if not extra_turn or self.seats[self.turn].id in self.finished_order:
            self.sixes = 0
            n = len(self.seats)
            for _ in range(n):
                self.turn = (self.turn + 1) % n
                if self.seats[self.turn].id not in self.finished_order:
                    break
        self._schedule(now, ANIM_GRACE)

    def roll(self, seat_id, now, auto=False) -> list[Event]:
        if self.finished:
            raise GameError('The game is over.')
        if self.seats[self.turn].id != seat_id:
            raise GameError("It's not your turn.")
        value = self.rng.randint(1, 6)
        self.roll_count += 1
        start = self.positions[seat_id]
        target = start + value
        path = []
        via = None
        end = start
        if target > 100:
            if self.settings['exactFinish']:
                via = 'overshoot'
            else:
                target = 100
        if via != 'overshoot':
            path = list(range(start + 1, target + 1))
            end = target
            if end in LADDERS:
                via, end = 'ladder', LADDERS[end]
            elif end in SNAKES:
                via, end = 'snake', SNAKES[end]
        self.positions[seat_id] = end
        ev = [Event('dice_rolled', {'seatId': seat_id, 'value': value, 'from': start, 'path': path,
                                    'landing': path[-1] if path else start, 'to': end, 'via': via,
                                    'auto': auto, 'roll': self.roll_count})]
        self.last_roll = ev[0].payload
        extra = False
        if end == 100:
            self.finished_order.append(seat_id)
            ev.append(Event('player_finished', {'seatId': seat_id, 'place': len(self.finished_order)}))
            remaining = [s for s in self.seats if s.id not in self.finished_order]
            if not self.settings['playToEnd'] or len(remaining) <= 1:
                self.finished = True
                self.deadline = None
                return ev
        elif value == 6 and self.settings['sixExtraTurn']:
            self.sixes += 1
            extra = self.sixes < 3        # at most two bonus rolls in a row
        steps = len(path) + (4 if via in ('snake', 'ladder') else 0)
        self._advance(now + steps * 0.18, extra)
        ev.append(Event('turn_changed', {'seatId': self.seats[self.turn].id,
                                         'deadline': deadline_ms(self.deadline)}))
        return ev

    def apply(self, seat_id, action, now):
        if action.get('type') != 'roll':
            raise GameError('Unknown action.')
        return self.roll(seat_id, now)

    def tick(self, now):
        if self.finished:
            return []
        cur = self.seats[self.turn]
        if cur.is_bot and now >= self.next_auto:
            return self.roll(cur.id, now, auto=True)
        if self.deadline and now >= self.deadline:
            return self.roll(cur.id, now, auto=True)
        return []

    def on_seat_left(self, seat_id, now):
        self.replace_with_bot(seat_id)
        if self.seats[self.turn].id == seat_id:
            self._schedule(now)
        return [Event('seat_replaced', {'seatId': seat_id, 'by': 'bot'})]

    def view_for(self, seat_id):
        return {
            'seats': [s.public() for s in self.seats],
            'positions': self.positions,
            'turn': None if self.finished else self.seats[self.turn].id,
            'finishedOrder': self.finished_order,
            'finished': self.finished,
            'lastRoll': self.last_roll,
            'turnDeadline': deadline_ms(self.deadline),
            'board': {'ladders': LADDERS, 'snakes': SNAKES},
            'settings': self.settings,
        }

    def results(self):
        if not self.finished:
            return None
        rest = sorted((s for s in self.seats if s.id not in self.finished_order),
                      key=lambda s: -self.positions[s.id])
        ranking = self.finished_order + [s.id for s in rest]
        return {'rankings': ranking, 'scores': dict(self.positions),
                'winners': ranking[:1], 'summary': {'rolls': self.roll_count}}
