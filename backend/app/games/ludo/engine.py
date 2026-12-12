"""Ludo. Server rolls the die and validates every move.

Coordinates
-----------
Each token has a *relative* progress ``r``:
  -1        in the yard (base)
  0..50     on the shared 52-square track; absolute square = (START[c] + r) % 52
  51..55    on the colour's home column
  56        home (finished)
A token therefore needs exactly 56 steps from its start square to home.
"""
from __future__ import annotations

from ..base import Event, GameEngine, GameError, deadline_ms

COLORS = ['red', 'green', 'yellow', 'blue']
START = {'red': 0, 'green': 13, 'yellow': 26, 'blue': 39}
STAR_SQUARES = {8, 21, 34, 47}
SAFE_SQUARES = set(START.values()) | STAR_SQUARES
HOME = 56
LAST_TRACK = 50
TOKENS = 4
BOT_DELAY = 0.9
TURN_SECONDS = 20
MOVE_ANIM = 0.16      # seconds per step clients spend animating; delays the next auto action


def colors_for(n):
    return {2: ['red', 'yellow'], 3: ['red', 'green', 'yellow'], 4: COLORS}[n]


class LudoEngine(GameEngine):
    game_type = 'ludo'
    min_players = 2
    max_players = 4
    supports_bots = True
    leave_policy = 'bot'

    def __init__(self, seats, settings=None, rng=None):
        super().__init__(seats, settings, rng)
        for seat, color in zip(seats, colors_for(len(seats))):
            seat.meta['color'] = color
        self.tokens = {s.id: [-1] * TOKENS for s in seats}
        self.turn = 0
        self.phase = 'roll'           # roll | move
        self.dice: int | None = None
        self.sixes = 0
        self.movable: list[int] = []
        self.finished_order: list[str] = []
        self.deadline: float | None = None
        self.next_auto = 0.0
        self.last_move: dict | None = None
        self.roll_count = 0
        self._schedule(0.0)

    @classmethod
    def clean_settings(cls, s):
        entry = s.get('entryRule')
        return {
            'entryRule': entry if entry in ('six', 'one_or_six') else 'six',
            'captureBonus': bool(s.get('captureBonus', True)),
            'homeBonus': bool(s.get('homeBonus', True)),
            'threeSixesForfeit': bool(s.get('threeSixesForfeit', True)),
            'safeStars': bool(s.get('safeStars', True)),
            'autoMoveSingle': bool(s.get('autoMoveSingle', True)),
            'turnTimer': bool(s.get('turnTimer', True)),
        }

    # ---------------------------------------------------------------- helpers
    def color(self, seat_id):
        return self.seat(seat_id).meta['color']

    def abs_square(self, seat_id, r):
        return None if r < 0 or r > LAST_TRACK else (START[self.color(seat_id)] + r) % 52

    def is_safe(self, square):
        if square in START.values():
            return True
        return self.settings['safeStars'] and square in STAR_SQUARES

    def current_turn(self):
        return [] if self.finished else [self.seats[self.turn].id]

    def _cur(self):
        return self.seats[self.turn]

    def _schedule(self, now, extra=0.0):
        cur = self._cur()
        self.next_auto = now + extra + (BOT_DELAY if cur.is_bot else 0.0)
        self.deadline = (now + extra + TURN_SECONDS) if (self.settings['turnTimer'] and not cur.is_bot) else None

    def legal_moves(self, seat_id, dice):
        out = []
        for i, r in enumerate(self.tokens[seat_id]):
            if r == HOME:
                continue
            if r == -1:
                if dice == 6 or (self.settings['entryRule'] == 'one_or_six' and dice == 1):
                    out.append(i)
            elif r + dice <= HOME:
                out.append(i)
        return out

    def _target(self, seat_id, idx, dice):
        r = self.tokens[seat_id][idx]
        return 0 if r == -1 else r + dice

    def _victims(self, seat_id, new_r):
        """Opponent tokens that would be captured by landing on new_r."""
        sq = self.abs_square(seat_id, new_r)
        if sq is None or self.is_safe(sq):
            return []
        hits = []
        for other, toks in self.tokens.items():
            if other == seat_id:
                continue
            for j, r in enumerate(toks):
                if self.abs_square(other, r) == sq:
                    hits.append((other, j))
        return hits

    # ---------------------------------------------------------------- actions
    def roll(self, seat_id, now, auto=False):
        if self.finished:
            raise GameError('The game is over.')
        if self._cur().id != seat_id:
            raise GameError("It's not your turn.")
        if self.phase != 'roll':
            raise GameError('Move a token first.')
        dice = self.rng.randint(1, 6)
        self.roll_count += 1
        self.dice = dice
        ev = [Event('dice_rolled', {'seatId': seat_id, 'value': dice, 'auto': auto, 'roll': self.roll_count})]
        if dice == 6:
            self.sixes += 1
            if self.sixes == 3 and self.settings['threeSixesForfeit']:
                ev.append(Event('turn_forfeited', {'seatId': seat_id, 'reason': 'three_sixes'}))
                self._end_turn(now, extra=False, delay=0.8)
                ev.append(self._turn_event())
                return ev
        self.movable = self.legal_moves(seat_id, dice)
        if not self.movable:
            ev.append(Event('no_moves', {'seatId': seat_id}))
            self._end_turn(now, extra=False, delay=0.8)
            ev.append(self._turn_event())
            return ev
        self.phase = 'move'
        self._schedule(now, 0.5)
        if len(self.movable) == 1 and self.settings['autoMoveSingle'] and not self._cur().is_bot:
            # Single legal move: the client animates the roll, then the server moves.
            self.next_auto = now + 0.7
        ev.append(Event('move_options', {'seatId': seat_id, 'tokens': self.movable,
                                         'deadline': deadline_ms(self.deadline)}))
        return ev

    def move(self, seat_id, idx, now, auto=False):
        if self.finished:
            raise GameError('The game is over.')
        if self._cur().id != seat_id:
            raise GameError("It's not your turn.")
        if self.phase != 'move':
            raise GameError('Roll the dice first.')
        if not isinstance(idx, int) or idx not in self.movable:
            raise GameError('That token cannot move.')
        dice = self.dice
        start = self.tokens[seat_id][idx]
        new_r = self._target(seat_id, idx, dice)
        victims = self._victims(seat_id, new_r)
        self.tokens[seat_id][idx] = new_r
        for other, j in victims:
            self.tokens[other][j] = -1
        reached_home = new_r == HOME
        self.last_move = {'seatId': seat_id, 'token': idx, 'from': start, 'to': new_r, 'dice': dice,
                          'captured': [{'seatId': o, 'token': j} for o, j in victims],
                          'home': reached_home, 'auto': auto}
        ev = [Event('token_moved', self.last_move)]
        steps = 1 if start == -1 else dice
        if all(r == HOME for r in self.tokens[seat_id]):
            self.finished_order.append(seat_id)
            ev.append(Event('player_finished', {'seatId': seat_id, 'place': len(self.finished_order)}))
            remaining = [s for s in self.seats if s.id not in self.finished_order]
            if len(remaining) <= 1:
                self.finished_order += [s.id for s in remaining]
                self.finished = True
                self.deadline = None
                self.phase = 'done'
                return ev
        extra = (dice == 6 or (victims and self.settings['captureBonus'])
                 or (reached_home and self.settings['homeBonus']))
        self._end_turn(now, extra=bool(extra), delay=steps * MOVE_ANIM + 0.3)
        ev.append(self._turn_event())
        return ev

    def _turn_event(self):
        return Event('turn_changed', {'seatId': self._cur().id, 'deadline': deadline_ms(self.deadline),
                                      'phase': self.phase})

    def _end_turn(self, now, extra, delay):
        self.phase = 'roll'
        self.movable = []
        cur = self._cur()
        if not extra or cur.id in self.finished_order:
            self.sixes = 0
            n = len(self.seats)
            for _ in range(n):
                self.turn = (self.turn + 1) % n
                if self.seats[self.turn].id not in self.finished_order:
                    break
        self._schedule(now, delay)

    def apply(self, seat_id, action, now):
        t = action.get('type')
        if t == 'roll':
            return self.roll(seat_id, now)
        if t == 'move':
            return self.move(seat_id, action.get('token'), now)
        raise GameError('Unknown action.')

    # ---------------------------------------------------------------- computer
    def choose_move(self, seat_id):
        """Heuristic: capture > finish > leave the yard > escape danger > safe square > advance furthest."""
        best, best_score = None, -1e9
        for idx in self.movable:
            r = self.tokens[seat_id][idx]
            new_r = self._target(seat_id, idx, self.dice)
            score = 0.0
            if self._victims(seat_id, new_r):
                score += 100
            if new_r == HOME:
                score += 80
            if r == -1:
                score += 60
            if new_r > LAST_TRACK:
                score += 40         # in the home column, untouchable
            sq_new = self.abs_square(seat_id, new_r)
            if sq_new is not None and self.is_safe(sq_new):
                score += 25
            if r >= 0 and self._threat(seat_id, r):
                score += 30         # escaping
            if sq_new is not None and not self.is_safe(sq_new) and self._threat(seat_id, new_r):
                score -= 50
            score += new_r * 0.3
            if score > best_score:
                best, best_score = idx, score
        return best

    def _threat(self, seat_id, r):
        sq = self.abs_square(seat_id, r)
        if sq is None or self.is_safe(sq):
            return False
        for other, toks in self.tokens.items():
            if other == seat_id:
                continue
            for orr in toks:
                osq = self.abs_square(other, orr)
                if osq is not None and 1 <= (sq - osq) % 52 <= 6:
                    return True
        return False

    def tick(self, now):
        if self.finished:
            return []
        cur = self._cur()
        auto_due = (cur.is_bot or (self.phase == 'move' and len(self.movable) == 1
                                   and self.settings['autoMoveSingle'])) and now >= self.next_auto
        timed_out = self.deadline is not None and now >= self.deadline
        if not (auto_due or timed_out):
            return []
        if self.phase == 'roll':
            if cur.is_bot or timed_out:
                return self.roll(cur.id, now, auto=True)
            return []
        return self.move(cur.id, self.choose_move(cur.id), now, auto=True)

    def on_seat_left(self, seat_id, now):
        self.replace_with_bot(seat_id)
        if self._cur().id == seat_id:
            self._schedule(now)
        return [Event('seat_replaced', {'seatId': seat_id, 'by': 'bot'})]

    def view_for(self, seat_id):
        return {
            'seats': [s.public() for s in self.seats],
            'tokens': self.tokens,
            'turn': None if self.finished else self._cur().id,
            'phase': self.phase,
            'dice': self.dice,
            'movable': self.movable if self.phase == 'move' else [],
            'finishedOrder': self.finished_order,
            'finished': self.finished,
            'lastMove': self.last_move,
            'turnDeadline': deadline_ms(self.deadline),
            'settings': self.settings,
            'board': {'start': START, 'safe': sorted(SAFE_SQUARES if self.settings['safeStars'] else set(START.values()))},
        }

    def results(self):
        if not self.finished:
            return None
        home = {sid: sum(1 for r in toks if r == HOME) for sid, toks in self.tokens.items()}
        return {'rankings': self.finished_order, 'scores': home, 'winners': self.finished_order[:1],
                'summary': {'rolls': self.roll_count}}
