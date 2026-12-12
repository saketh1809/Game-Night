"""Online team Taboo-style word game. Server deals words, runs the timer and
keeps score. The secret word and its forbidden words go only to the clue giver
and (by default) the opposing team, who watch for taboo words. The clue
giver's own teammates never receive them."""
from __future__ import annotations

import json
import os
from functools import lru_cache

from ..base import Event, GameEngine, GameError, deadline_ms

WORDS_PATH = os.environ.get('TABOO_WORDS', os.path.join(
    os.path.dirname(__file__), '..', '..', '..', '..', 'shared', 'taboo_words.json'))
DURATIONS = (30, 60, 90, 120)


@lru_cache(maxsize=1)
def load_words():
    for path in (WORDS_PATH, os.path.join(os.path.dirname(__file__), 'taboo_words.json')):
        if os.path.exists(path):
            with open(path, encoding='utf-8') as f:
                return json.load(f)
    raise RuntimeError('taboo_words.json not found')


def category_ids():
    return [c['id'] for c in load_words()['categories']]


def word_pool(category):
    data = load_words()
    cards = []
    for c in data['categories']:
        if category in ('all', 'random_mix') or c['id'] == category:
            cards += [{**w, 'category': c['id']} for w in c['words']]
    return cards


class WordDeck:
    """Deals every word of the pool once before any word repeats."""

    def __init__(self, category, rng):
        self.category = category
        self.rng = rng
        self.cards = []
        self.dealt = 0
        self._refill()

    def _refill(self):
        self.cards = word_pool(self.category)
        self.rng.shuffle(self.cards)

    def draw(self):
        if not self.cards:
            self._refill()
        self.dealt += 1
        return self.cards.pop()


class TabooEngine(GameEngine):
    game_type = 'taboo'
    min_players = 2
    max_players = 16
    supports_bots = False
    leave_policy = 'remove'
    TEAM_NAMES = ['Red Team', 'Green Team']

    def __init__(self, seats, settings=None, rng=None):
        super().__init__(seats, settings, rng)
        self._assign_teams()
        self.deck = WordDeck(self.settings['category'], self.rng)
        self.scores = [0, 0]
        self.round = 1
        self.team_turn = 0
        self.giver_index = [0, 0]           # rotation pointer per team
        self.phase = 'ready'                # ready | playing | turn_over | done
        self.card = None
        self.deadline: float | None = None
        self.turn_log: list[dict] = []      # this turn's words: {'word', 'result'}
        self.history: list[dict] = []
        self.skips = 0
        self.left: set[str] = set()

    @classmethod
    def clean_settings(cls, s):
        try:
            rounds = max(1, min(10, int(s.get('rounds', 3))))
            dur = int(s.get('duration', 60))
            max_skips = max(0, min(10, int(s.get('maxSkips', 0))))
        except (TypeError, ValueError):
            rounds, dur, max_skips = 3, 60, 0
        cat = s.get('category', 'all')
        return {
            'rounds': rounds,
            'duration': dur if dur in DURATIONS else 60,
            'category': cat if cat in category_ids() + ['all'] else 'all',
            'skipPenalty': bool(s.get('skipPenalty', False)),
            'maxSkips': max_skips,
            'opponentsSeeCard': bool(s.get('opponentsSeeCard', True)),
        }

    # ---------------------------------------------------------------- teams
    def _assign_teams(self):
        counts = [0, 0]
        for s in self.seats:
            if s.team in (0, 1):
                counts[s.team] += 1
        for s in self.seats:
            if s.team not in (0, 1):
                s.team = 0 if counts[0] <= counts[1] else 1
                counts[s.team] += 1
        if 0 in counts:
            raise GameError('Each team needs at least one player.')

    def team(self, t):
        return [s for s in self.seats if s.team == t and s.id not in self.left]

    def giver(self):
        members = self.team(self.team_turn)
        if not members:
            return None
        return members[self.giver_index[self.team_turn] % len(members)]

    def can_see_card(self, seat_id):
        if seat_id is None or self.phase != 'playing':
            return False
        g = self.giver()
        if g and g.id == seat_id:
            return True
        s = next((x for x in self.seats if x.id == seat_id), None)
        return bool(s and self.settings['opponentsSeeCard'] and s.team != self.team_turn)

    def current_turn(self):
        g = self.giver()
        return [g.id] if g and not self.finished else []

    # ---------------------------------------------------------------- actions
    def _draw(self):
        self.card = self.deck.draw()

    def apply(self, seat_id, action, now):
        t = action.get('type')
        if self.finished:
            raise GameError('The game is over.')
        me = self.seat(seat_id)
        giver = self.giver()
        ev: list[Event] = []
        if t == 'start_turn':
            if self.phase != 'ready':
                raise GameError('A turn is already running.' if self.phase == 'playing' else 'Go to the next turn first.')
            if not giver or giver.id != seat_id:
                raise GameError(f'Only {giver.name if giver else "the clue giver"} can start this turn.')
            self.phase = 'playing'
            self.turn_log = []
            self.skips = 0
            self.deadline = now + self.settings['duration']
            self._draw()
            ev.append(Event('turn_started', {'giver': seat_id, 'team': self.team_turn,
                                             'deadline': deadline_ms(self.deadline)}))
        elif t in ('correct', 'skip'):
            if self.phase != 'playing':
                raise GameError('No turn is running.')
            if not giver or giver.id != seat_id:
                raise GameError('Only the clue giver can do that.')
            if t == 'skip':
                if self.settings['maxSkips'] and self.skips >= self.settings['maxSkips']:
                    raise GameError('No skips left this turn.')
                self.skips += 1
                if self.settings['skipPenalty']:
                    self.scores[self.team_turn] -= 1
            else:
                self.scores[self.team_turn] += 1
            self.turn_log.append({'word': self.card['word'], 'result': t})
            ev.append(Event('word_result', {'result': t, 'word': self.card['word'], 'by': seat_id,
                                            'scores': self.scores}))
            self._draw()
        elif t == 'taboo':
            if self.phase != 'playing':
                raise GameError('No turn is running.')
            if not (giver and giver.id == seat_id) and not (self.settings['opponentsSeeCard'] and me.team != self.team_turn):
                raise GameError('Only the clue giver or the other team can call taboo.')
            self.scores[self.team_turn] -= 1
            self.turn_log.append({'word': self.card['word'], 'result': 'taboo'})
            ev.append(Event('word_result', {'result': 'taboo', 'word': self.card['word'], 'by': seat_id,
                                            'scores': self.scores}))
            self._draw()
        elif t == 'next_turn':
            if self.phase != 'turn_over':
                raise GameError('The turn is not over yet.')
            self._next_turn()
            ev.append(Event('turn_ready', {'giver': self.giver().id if self.giver() else None}))
        else:
            raise GameError('Unknown action.')
        return ev

    def _end_turn(self, now):
        self.history.append({'round': self.round, 'team': self.team_turn,
                             'giver': self.giver().id if self.giver() else None, 'words': self.turn_log})
        self.phase = 'turn_over'
        self.card = None
        self.deadline = None
        last_team = self.team_turn == 1
        if last_team and self.round >= self.settings['rounds']:
            self.finished = True
            self.phase = 'done'
        return [Event('turn_ended', {'team': self.team_turn, 'words': self.turn_log, 'scores': self.scores,
                                     'finished': self.finished})]

    def _next_turn(self):
        self.giver_index[self.team_turn] += 1
        if self.team_turn == 1:
            self.round += 1
        self.team_turn = 1 - self.team_turn
        self.phase = 'ready'

    def tick(self, now):
        if self.phase == 'playing' and self.deadline and now >= self.deadline:
            return self._end_turn(now)
        return []

    def on_seat_left(self, seat_id, now):
        self.left.add(seat_id)
        ev = [Event('player_out', {'seatId': seat_id, 'reason': 'left'})]
        if not self.team(0) or not self.team(1):
            self.finished = True
            self.phase = 'done'
            self.card = None
            ev.append(Event('game_over', {'reason': 'team_empty'}))
        elif self.phase == 'playing' and self.giver() is None:
            ev += self._end_turn(now)
        return ev

    def view_for(self, seat_id):
        g = self.giver()
        me = next((s for s in self.seats if s.id == seat_id), None)
        view = {
            'seats': [{**s.public(), 'left': s.id in self.left} for s in self.seats],
            'teams': [{'name': self.TEAM_NAMES[i], 'score': self.scores[i],
                       'members': [s.id for s in self.team(i)]} for i in (0, 1)],
            'round': self.round, 'rounds': self.settings['rounds'],
            'teamTurn': self.team_turn, 'giver': g.id if g else None,
            'phase': self.phase, 'deadline': deadline_ms(self.deadline),
            'settings': self.settings,
            'turnLog': self.turn_log,      # only words already played; never the live card
            'skipsUsed': self.skips,
            'finished': self.finished,
            'myTeam': me.team if me else None,
            'role': ('giver' if g and me and g.id == me.id else
                     'guesser' if me and me.team == self.team_turn else
                     'watcher' if me else 'spectator'),
            'card': None,
        }
        if self.card and self.can_see_card(seat_id):
            view['card'] = {'word': self.card['word'], 'taboo': self.card['taboo'], 'category': self.card['category']}
        if self.finished:
            view['history'] = self.history
        return view

    def results(self):
        if not self.finished:
            return None
        order = sorted((0, 1), key=lambda t: -self.scores[t])
        tie = self.scores[0] == self.scores[1]
        rankings = [s.id for t in order for s in self.seats if s.team == t]
        winners = [] if tie else [s.id for s in self.seats if s.team == order[0]]
        return {'rankings': rankings, 'scores': {s.id: self.scores[s.team] for s in self.seats},
                'winners': winners, 'summary': {'teamScores': self.scores, 'tie': tie}}
