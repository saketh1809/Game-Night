"""Multiplayer Sudoku (competitive and cooperative).

The solution never leaves the server. Every entry is checked on the server
and the client only learns whether *that* entry was right (like the
"mistake checking" of popular Sudoku apps). Notes in competitive mode are
private to the client; in cooperative mode they are part of the shared board.
"""
from __future__ import annotations

import time

from ..base import Event, GameEngine, GameError
from .core import DIFFICULTIES, find_hint, new_puzzle

LOCK_SECONDS = 4.0
HINT_COOLDOWN = 20.0   # seconds between hints on one board


class Board:
    def __init__(self, puzzle):
        self.entries: dict[int, dict] = {}       # cell -> {'v': int, 'ok': bool, 'by': seat}
        self.notes: dict[int, list[int]] = {}
        self.mistakes = 0
        self.hints = 0
        self.last_hint: float | None = None
        self.finished_at: float | None = None
        self.puzzle = puzzle

    def correct_grid(self):
        g = list(self.puzzle)
        for i, e in self.entries.items():
            if e['ok']:
                g[i] = e['v']
        return g

    def progress(self, empties):
        done = sum(1 for e in self.entries.values() if e['ok'])
        return round(100 * done / empties) if empties else 100

    def complete(self):
        return 0 not in self.correct_grid()


class SudokuEngine(GameEngine):
    game_type = 'sudoku'
    min_players = 1
    max_players = 8
    supports_bots = False
    leave_policy = 'forfeit'

    def __init__(self, seats, settings=None, rng=None, puzzle=None):
        super().__init__(seats, settings, rng)
        if puzzle:
            self.puzzle, self.solution = puzzle
        else:
            self.puzzle, self.solution = new_puzzle(self.settings['difficulty'], self.rng)
        self.empties = self.puzzle.count(0)
        coop = self.settings['mode'] == 'coop'
        self.shared = Board(self.puzzle) if coop else None
        self.boards = {} if coop else {s.id: Board(self.puzzle) for s in seats}
        self.locks: dict[int, tuple[str, float]] = {}
        self.started_at: float | None = time.time()
        self.finish_order: list[str] = []
        self.forfeited: set[str] = set()
        self.ended_at: float | None = None

    @classmethod
    def clean_settings(cls, s):
        d = s.get('difficulty')
        try:
            hints = max(0, min(10, int(s.get('hints', 3))))
            max_m = max(0, min(10, int(s.get('maxMistakes', 0))))
        except (TypeError, ValueError):
            hints, max_m = 3, 0
        return {
            'difficulty': d if d in DIFFICULTIES else 'medium',
            'mode': 'coop' if s.get('mode') == 'coop' else 'competitive',
            'hints': hints,
            'maxMistakes': max_m,                         # 0 = unlimited
            'firstWins': bool(s.get('firstWins', True)),  # end as soon as one player finishes
        }

    # ------------------------------------------------------------------ helpers
    def board(self, seat_id):
        if self.shared:
            return self.shared
        b = self.boards.get(seat_id)
        if not b:
            raise GameError('You are not playing this puzzle.')
        return b

    def _check_open(self, seat_id, now):
        if self.finished:
            raise GameError('The game is over.')
        if seat_id in self.forfeited:
            raise GameError('You are out of this game.')
        self.started_at = self.started_at or now
        b = self.board(seat_id)
        if b.finished_at:
            raise GameError('You already finished!')
        return b

    def _cell(self, action):
        c = action.get('cell')
        if not isinstance(c, int) or not 0 <= c < 81:
            raise GameError('Invalid cell.')
        if self.puzzle[c]:
            raise GameError('That number is part of the puzzle.')
        return c

    def _check_lock(self, seat_id, cell, now):
        holder = self.locks.get(cell)
        if self.shared and holder and holder[0] != seat_id and holder[1] > now:
            raise GameError(f'{self.seat(holder[0]).name} is editing that cell.')

    def _maybe_finish(self, seat_id, b, now, ev):
        if not b.complete() or b.finished_at:
            return
        b.finished_at = now
        if self.shared:
            self.finish_order = [s.id for s in self.seats]
            self.finished = True
        else:
            self.finish_order.append(seat_id)
            ev.append(Event('player_finished', {'seatId': seat_id, 'place': len(self.finish_order),
                                                'seconds': round(now - (self.started_at or now))}))
            active = [s.id for s in self.seats if s.id not in self.forfeited]
            if self.settings['firstWins'] or all(self.boards[s].finished_at for s in active):
                self.finished = True
        if self.finished:
            self.ended_at = now

    # ------------------------------------------------------------------ actions
    def apply(self, seat_id, action, now):
        t = action.get('type')
        ev: list[Event] = []
        if t == 'place':
            b = self._check_open(seat_id, now)
            cell = self._cell(action)
            v = action.get('value')
            if not isinstance(v, int) or not 1 <= v <= 9:
                raise GameError('Pick a number from 1 to 9.')
            self._check_lock(seat_id, cell, now)
            cur = b.entries.get(cell)
            if cur and cur['ok']:
                raise GameError('That cell is already solved.')
            ok = self.solution[cell] == v
            b.entries[cell] = {'v': v, 'ok': ok, 'by': seat_id}
            if ok:
                b.notes.pop(cell, None)
                # auto-remove the placed number from notes of peers (shared notes only)
                if self.shared:
                    r, c = divmod(cell, 9)
                    for i in list(b.notes):
                        ri, ci = divmod(i, 9)
                        if ri == r or ci == c or (ri // 3 == r // 3 and ci // 3 == c // 3):
                            b.notes[i] = [n for n in b.notes[i] if n != v]
            else:
                b.mistakes += 1
            ev.append(Event('cell_result', {'seatId': seat_id, 'cell': cell, 'ok': ok,
                                            'value': v if (ok or self.shared) else None}, to=None if self.shared else seat_id))
            if not ok and self.settings['maxMistakes'] and b.mistakes >= self.settings['maxMistakes']:
                if self.shared:
                    self.finished = True
                    self.ended_at = now
                    ev.append(Event('team_failed', {'mistakes': b.mistakes}))
                else:
                    self.forfeited.add(seat_id)
                    ev.append(Event('player_out', {'seatId': seat_id, 'reason': 'mistakes'}))
                    self._check_all_out(now)
            self._maybe_finish(seat_id, b, now, ev)
            ev.append(Event('progress', {'seatId': seat_id, 'progress': b.progress(self.empties)}))
        elif t == 'erase':
            b = self._check_open(seat_id, now)
            cell = self._cell(action)
            self._check_lock(seat_id, cell, now)
            e = b.entries.get(cell)
            if e and e['ok']:
                raise GameError('Correct numbers stay on the board.')
            b.entries.pop(cell, None)
            b.notes.pop(cell, None)
        elif t == 'note':
            if not self.shared:
                raise GameError('Notes are kept on your device in competitive games.')
            b = self._check_open(seat_id, now)
            cell = self._cell(action)
            self._check_lock(seat_id, cell, now)
            v = action.get('value')
            if not isinstance(v, int) or not 1 <= v <= 9:
                raise GameError('Invalid note.')
            notes = set(b.notes.get(cell, []))
            notes ^= {v}
            b.notes[cell] = sorted(notes)
        elif t == 'select':
            if not self.shared:
                return []
            cell = action.get('cell')
            if not isinstance(cell, int) or not 0 <= cell < 81:
                raise GameError('Invalid cell.')
            for k, (sid, _) in list(self.locks.items()):
                if sid == seat_id:
                    del self.locks[k]
            holder = self.locks.get(cell)
            if not (holder and holder[0] != seat_id and holder[1] > now):
                self.locks[cell] = (seat_id, now + LOCK_SECONDS)
        elif t == 'hint':
            b = self._check_open(seat_id, now)
            if b.hints >= self.settings['hints']:
                raise GameError('No hints left.')
            last = getattr(b, 'last_hint', None)
            if last is not None and now - last < HINT_COOLDOWN:
                raise GameError(f'Next hint in {int(HINT_COOLDOWN - (now - last) + 0.999)} s.')
            grid = b.correct_grid()
            hint = find_hint(grid, self.solution)
            if not hint:
                raise GameError('Nothing to hint.')
            b.hints += 1
            b.last_hint = now
            b.entries[hint['cell']] = {'v': hint['value'], 'ok': True, 'by': seat_id}
            b.notes.pop(hint['cell'], None)
            ev.append(Event('hint', hint, to=None if self.shared else seat_id))
            self._maybe_finish(seat_id, b, now, ev)
        elif t == 'give_up':
            if self.shared:
                raise GameError('Leave the room to stop playing.')
            self.forfeited.add(seat_id)
            ev.append(Event('player_out', {'seatId': seat_id, 'reason': 'gave_up'}))
            self._check_all_out(now)
        else:
            raise GameError('Unknown action.')
        return ev or [Event('noop', {}, to=seat_id)]

    def _check_all_out(self, now):
        active = [s.id for s in self.seats if s.id not in self.forfeited]
        if not active or all(self.boards[s].finished_at for s in active):
            self.finished = True
            self.ended_at = now

    def on_seat_left(self, seat_id, now):
        if self.shared:
            return []
        self.forfeited.add(seat_id)
        self._check_all_out(now)
        return [Event('player_out', {'seatId': seat_id, 'reason': 'left'})]

    # ------------------------------------------------------------------ views
    def _board_view(self, b: Board):
        return {
            'entries': {str(i): {'v': e['v'], 'ok': e['ok'], 'by': e['by']} for i, e in b.entries.items()},
            'notes': {str(i): n for i, n in b.notes.items() if n},
            'mistakes': b.mistakes, 'hintsUsed': b.hints,
            'hintReadyAt': int((b.last_hint + HINT_COOLDOWN) * 1000) if getattr(b, 'last_hint', None) else None,
            'finishedAt': int(b.finished_at * 1000) if b.finished_at else None,
        }

    def view_for(self, seat_id):
        players = []
        for s in self.seats:
            b = self.shared or self.boards[s.id]
            players.append({**s.public(), 'progress': b.progress(self.empties), 'mistakes': b.mistakes,
                            'finished': bool(b.finished_at) and not self.shared,
                            'out': s.id in self.forfeited,
                            'seconds': round(b.finished_at - self.started_at) if (b.finished_at and self.started_at) else None})
        mine = None
        if self.shared:
            mine = self._board_view(self.shared)
        elif seat_id in self.boards:
            mine = self._board_view(self.boards[seat_id])
        view = {
            'puzzle': ''.join(map(str, self.puzzle)),
            'difficulty': self.settings['difficulty'],
            'mode': self.settings['mode'],
            'settings': self.settings,
            'board': mine,
            'players': players,
            'startedAt': int(self.started_at * 1000) if self.started_at else None,
            'finished': self.finished,
            'finishOrder': self.finish_order,
            'locks': {str(c): sid for c, (sid, until) in self.locks.items()} if self.shared else {},
        }
        if self.finished:
            # Reveal the solution only once the game is over.
            view['solution'] = ''.join(map(str, self.solution))
        return view

    def results(self):
        if not self.finished:
            return None
        def key(s):
            b = self.shared or self.boards[s.id]
            return (0 if b.finished_at else 1, b.finished_at or 0, -b.progress(self.empties), b.mistakes)
        order = [s.id for s in sorted(self.seats, key=key)]
        scores = {s.id: (self.shared or self.boards[s.id]).progress(self.empties) for s in self.seats}
        winners = [order[0]] if (not self.shared and (self.boards[order[0]].finished_at)) else (
            order if self.shared and self.shared.complete() else [])
        return {'rankings': order, 'scores': scores, 'winners': winners,
                'summary': {'difficulty': self.settings['difficulty'], 'mode': self.settings['mode'],
                            'seconds': round((self.ended_at or 0) - (self.started_at or self.ended_at or 0))}}
