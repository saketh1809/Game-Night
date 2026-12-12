"""Chess for two players (or one player against the computer).

The server owns the position and validates every move. Spectators (room
members without a seat) receive the same public view as players; chess has
no hidden information.
"""
from __future__ import annotations

import threading
import time

from ..base import Event, GameEngine, GameError
from .bot import choose_move
from .core import Position, name, uci

TIME_CONTROLS = (0, 1, 3, 5, 10, 15, 30)       # minutes per side, 0 = untimed
INCREMENTS = (0, 1, 2, 3, 5, 10)
BOT_MIN_DELAY = 0.6                            # let the opponent's move animate first


class ChessEngine(GameEngine):
    game_type = 'chess'
    min_players = 2
    max_players = 2
    supports_bots = True
    leave_policy = 'forfeit'

    def __init__(self, seats, settings=None, rng=None):
        super().__init__(seats, settings, rng)
        pick = self.settings['hostColor']
        if pick == 'random':
            pick = self.rng.choice(['white', 'black'])
        first, second = ('w', 'b') if pick == 'white' else ('b', 'w')
        seats[0].meta['color'] = 'white' if first == 'w' else 'black'
        seats[1].meta['color'] = 'white' if second == 'w' else 'black'
        self.colors = {seats[0].id: first, seats[1].id: second}
        self.pos = Position()
        self.history: list[dict] = []           # {uci, san, color, captured, fen}
        self.keys: dict[str, int] = {self.pos.key(): 1}
        self.captured = {'w': [], 'b': []}      # pieces captured BY that colour
        self.result: dict | None = None        # {'winner': 'w'|'b'|None, 'reason': str}
        self.draw_offer: str | None = None     # seat id that offered
        minutes = self.settings['minutes']
        self.clock = {'w': minutes * 60.0, 'b': minutes * 60.0} if minutes else None
        self.turn_started: float | None = None
        self._legal = self.pos.legal_moves()
        self._bot_job = None
        self._bot_ready_at = 0.0

    # pickling (Redis snapshot): threads cannot be pickled
    def __getstate__(self):
        d = dict(self.__dict__)
        d['_bot_job'] = None
        return d

    @classmethod
    def clean_settings(cls, s):
        color = s.get('hostColor')
        level = s.get('botLevel')
        minutes = s.get('minutes', 0)
        inc = s.get('increment', 0)
        return {
            'hostColor': color if color in ('white', 'black', 'random') else 'white',
            'botLevel': level if level in ('easy', 'medium', 'hard') else 'medium',
            'minutes': minutes if minutes in TIME_CONTROLS else 0,
            'increment': inc if inc in INCREMENTS else 0,
            'allowUndo': bool(s.get('allowUndo', True)),
        }

    # ---------------------------------------------------------------- helpers
    def seat_for(self, color):
        return next(sid for sid, c in self.colors.items() if c == color)

    def current_turn(self):
        return [] if self.finished else [self.seat_for(self.pos.turn)]

    def _clock_left(self, color, now):
        if not self.clock:
            return None
        left = self.clock[color]
        if color == self.pos.turn and self.turn_started is not None and not self.finished:
            left -= now - self.turn_started
        return max(0.0, left)

    def _finish(self, winner, reason):
        self.finished = True
        self.result = {'winner': winner, 'reason': reason}
        self.draw_offer = None
        self._bot_job = None
        return Event('game_over', {'winner': self.seat_for(winner) if winner else None, 'color': winner, 'reason': reason})

    # ---------------------------------------------------------------- moves
    def _play(self, seat_id, move, now) -> list[Event]:
        color = self.colors[seat_id]
        if self.finished:
            raise GameError('The game is over.')
        if color != self.pos.turn:
            raise GameError("It's not your turn.")
        if move not in self._legal:
            raise GameError('That move is not legal.')
        events = []
        if self.clock:
            if self.turn_started is not None:
                self.clock[color] -= now - self.turn_started
                if self.clock[color] <= 0:
                    self.clock[color] = 0
                    return [self._timeout(color)]
                self.clock[color] += self.settings['increment']
        san = self.pos.san(move, self._legal)
        captured = self.pos.push(move)
        if captured:
            self.captured[color].append(captured)
        key = self.pos.key()
        self.keys[key] = self.keys.get(key, 0) + 1
        self.history.append({'uci': uci(move), 'san': san, 'color': color, 'captured': captured or None,
                             'fen': self.pos.fen()})
        self._legal = self.pos.legal_moves()
        self.turn_started = now
        if self.draw_offer and self.draw_offer != seat_id:
            self.draw_offer = None      # moving declines an offer
        check = self.pos.in_check()
        events.append(Event('move_made', {'seatId': seat_id, 'uci': uci(move), 'san': san, 'from': name(move[0]),
                                          'to': name(move[1]), 'captured': captured or None, 'check': check,
                                          'castle': 'O-O' in san, 'promotion': move[2] or None}))
        if not self._legal:
            events.append(self._finish(color if check else None, 'checkmate' if check else 'stalemate'))
        elif self.pos.insufficient_material():
            events.append(self._finish(None, 'insufficient material'))
        elif self.keys[key] >= 3:
            events.append(self._finish(None, 'threefold repetition'))
        elif self.pos.halfmove >= 100:
            events.append(self._finish(None, 'fifty-move rule'))
        else:
            events.append(Event('turn_changed', {'seatId': self.seat_for(self.pos.turn)}))
            if self.seat(self.seat_for(self.pos.turn)).is_bot:
                self._bot_ready_at = now + BOT_MIN_DELAY
        return events

    def _timeout(self, color):
        other = 'b' if color == 'w' else 'w'
        # A flag fall is a draw if the opponent cannot possibly mate.
        mat = [p for p in self.pos.board if p and (p.isupper() if other == 'w' else p.islower()) and p.upper() != 'K']
        can_mate = any(p.upper() in 'PRQ' for p in mat) or len(mat) >= 2
        return self._finish(other if can_mate else None, 'timeout')

    def _undo(self, seat_id):
        """Take back the last full move (used against the computer)."""
        if not self.settings['allowUndo']:
            raise GameError('Take-backs are off for this game.')
        if any(not s.is_bot for s in self.seats if s.id != seat_id):
            raise GameError('Take-backs are only available against the computer.')
        mine = self.colors[seat_id]
        # undo back to (and including) this player's last move
        while self.history:
            last = self.history.pop()
            if last['captured']:
                self.captured[last['color']].pop()
            if last['color'] == mine:
                break
        self.pos = Position(self.history[-1]['fen']) if self.history else Position()
        self.keys = {}
        replay = Position()
        self.keys[replay.key()] = 1
        for h in self.history:
            k = ' '.join(h['fen'].split()[:4])
            self.keys[k] = self.keys.get(k, 0) + 1
        self._legal = self.pos.legal_moves()
        self._bot_job = None
        self.draw_offer = None
        return [Event('move_undone', {'seatId': seat_id, 'ply': len(self.history)})]

    def apply(self, seat_id, action, now):
        t = action.get('type')
        if seat_id not in self.colors:
            raise GameError('You are watching this game.')
        if t == 'move':
            move = self.pos.parse_uci(str(action.get('uci', '')))
            if not move:
                raise GameError('Invalid move.')
            # auto-queen when a promotion arrives without a piece
            if not move[2] and (move[0], move[1], 'q') in self._legal:
                move = (move[0], move[1], 'q')
            return self._play(seat_id, move, now)
        if self.finished:
            raise GameError('The game is over.')
        if t == 'resign':
            loser = self.colors[seat_id]
            return [self._finish('b' if loser == 'w' else 'w', 'resignation')]
        if t == 'offer_draw':
            other = next(s for s in self.seats if s.id != seat_id)
            if other.is_bot:
                # the computer accepts a draw only when it is clearly worse
                from .bot import evaluate
                me_to_move = self.pos.turn == self.colors[other.id]
                score = evaluate(self.pos) * (1 if me_to_move else -1)
                if score < -150:
                    return [self._finish(None, 'agreement')]
                return [Event('draw_declined', {'seatId': other.id})]
            self.draw_offer = seat_id
            return [Event('draw_offered', {'seatId': seat_id})]
        if t == 'accept_draw':
            if not self.draw_offer or self.draw_offer == seat_id:
                raise GameError('There is no draw offer to accept.')
            return [self._finish(None, 'agreement')]
        if t == 'decline_draw':
            if self.draw_offer and self.draw_offer != seat_id:
                self.draw_offer = None
                return [Event('draw_declined', {'seatId': seat_id})]
            return []
        if t == 'undo':
            return self._undo(seat_id)
        raise GameError('Unknown action.')

    # ---------------------------------------------------------------- timers & bot
    def tick(self, now):
        if self.finished:
            return []
        color = self.pos.turn
        if self.clock and self.turn_started is not None and self._clock_left(color, now) <= 0:
            self.clock[color] = 0
            return [self._timeout(color)]
        seat = self.seat(self.seat_for(color))
        if not seat.is_bot:
            return []
        if self._bot_job is None:
            if now < self._bot_ready_at:
                return []
            job = {'fen': self.pos.fen(), 'move': None, 'done': False}
            level = self.settings['botLevel']

            def run(job=job, fen=job['fen']):
                try:
                    job['move'] = choose_move(Position(fen), level, self.rng)
                finally:
                    job['done'] = True
            self._bot_job = job
            threading.Thread(target=run, daemon=True).start()
            return []
        job = self._bot_job
        if not job['done']:
            return []
        self._bot_job = None
        if job['fen'] != self.pos.fen() or not job['move']:
            return []
        return self._play(seat.id, job['move'], now)

    def on_seat_left(self, seat_id, now):
        if self.finished:
            return []
        loser = self.colors[seat_id]
        return [self._finish('b' if loser == 'w' else 'w', 'abandoned')]

    # ---------------------------------------------------------------- views
    def view_for(self, seat_id):
        now = time.time()
        mine = self.colors.get(seat_id)
        my_turn = mine is not None and mine == self.pos.turn and not self.finished
        last = self.history[-1] if self.history else None
        return {
            'seats': [s.public() for s in self.seats],
            'colors': self.colors,
            'myColor': mine,
            'spectator': mine is None,
            'fen': self.pos.fen(),
            'board': [p or None for p in self.pos.board],
            'turnColor': self.pos.turn,
            'turn': None if self.finished else self.seat_for(self.pos.turn),
            'legal': [uci(m) for m in self._legal] if my_turn else [],
            'check': self.pos.in_check() and not self.finished or (self.result or {}).get('reason') == 'checkmate',
            'lastMove': {'from': last['uci'][:2], 'to': last['uci'][2:4]} if last else None,
            'moves': [h['san'] for h in self.history],
            'captured': self.captured,
            'clock': {c: int(self._clock_left(c, now) * 1000) for c in 'wb'} if self.clock else None,
            'clockRunning': bool(self.clock and self.turn_started is not None and not self.finished),
            'drawOffer': self.draw_offer,
            'thinking': self._bot_job is not None,
            'result': self.result,
            'finished': self.finished,
            'canUndo': bool(mine and self.settings['allowUndo'] and any(s.is_bot for s in self.seats)
                            and any(h['color'] == mine for h in self.history) and not self.finished),
            'settings': self.settings,
        }

    def results(self):
        if not self.finished:
            return None
        w = (self.result or {}).get('winner')
        if w:
            win = self.seat_for(w)
            lose = next(s.id for s in self.seats if s.id != win)
            ranking, winners = [win, lose], [win]
        else:
            ranking, winners = [s.id for s in self.seats], []
        return {'rankings': ranking, 'winners': winners,
                'scores': {s.id: (1 if s.id in winners else 0.5 if not winners else 0) for s in self.seats},
                'summary': {'reason': self.result['reason'], 'moves': len(self.history),
                            'draw': not winners}}
