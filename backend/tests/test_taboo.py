import random

import pytest

from app.games.base import GameError, Seat
from app.games.taboo.engine import TabooEngine, WordDeck, category_ids, word_pool


def seats():
    return [Seat('a1', 'A1', team=0), Seat('a2', 'A2', team=0), Seat('b1', 'B1', team=1), Seat('b2', 'B2', team=1)]


def test_categories_and_original_pool():
    ids = category_ids()
    for c in ['general', 'movies', 'sports', 'food', 'technology', 'animals', 'places', 'objects',
              'entertainment', 'random']:
        assert c in ids
        pool = word_pool(c)
        assert len(pool) >= 20 and all(len(w['taboo']) == 5 for w in pool)


def test_no_repeats_until_pool_exhausted():
    d = WordDeck('food', random.Random(1))
    n = len(word_pool('food'))
    words = [d.draw()['word'] for _ in range(n)]
    assert len(set(words)) == n
    assert d.draw()['word'] in words              # reshuffled after exhaustion


def test_category_filter():
    d = WordDeck('animals', random.Random(2))
    assert all(d.draw()['category'] == 'animals' for _ in range(10))


def test_secret_word_visibility():
    e = TabooEngine(seats(), {'opponentsSeeCard': True})
    e.apply('a1', {'type': 'start_turn'}, 0)
    assert e.view_for('a1')['card'] is not None          # clue giver
    assert e.view_for('a2')['card'] is None              # own teammate (guesser)
    assert e.view_for('b1')['card'] is not None          # opponent watcher
    assert e.view_for(None)['card'] is None              # spectator
    e2 = TabooEngine(seats(), {'opponentsSeeCard': False})
    e2.apply('a1', {'type': 'start_turn'}, 0)
    assert e2.view_for('b1')['card'] is None


def test_scoring_timer_and_rotation():
    e = TabooEngine(seats(), {'rounds': 2, 'duration': 30, 'skipPenalty': True})
    with pytest.raises(GameError):
        e.apply('a2', {'type': 'start_turn'}, 0)        # not the giver
    e.apply('a1', {'type': 'start_turn'}, 0)
    e.apply('a1', {'type': 'correct'}, 1)
    e.apply('a1', {'type': 'correct'}, 2)
    e.apply('a1', {'type': 'skip'}, 3)
    e.apply('b1', {'type': 'taboo'}, 4)                  # opponent buzzes
    with pytest.raises(GameError):
        e.apply('a2', {'type': 'correct'}, 5)            # guessers cannot score
    assert e.scores == [0, 0]          # +2 correct, -1 skip penalty, -1 taboo
    assert e.tick(29) == []
    ev = e.tick(31)                                       # server timer ends the turn
    assert ev[0].name == 'turn_ended' and e.phase == 'turn_over'
    e.apply('b2', {'type': 'next_turn'}, 32)
    assert e.giver().id == 'b1'
    e.apply('b1', {'type': 'start_turn'}, 33)
    e.tick(70)
    e.apply('a1', {'type': 'next_turn'}, 71)
    assert e.giver().id == 'a2'                           # rotation within team
    e.apply('a2', {'type': 'start_turn'}, 72)
    e.tick(110)
    e.apply('a2', {'type': 'next_turn'}, 111)
    e.apply('b2', {'type': 'start_turn'}, 112)
    e.tick(150)
    assert e.finished
    assert e.results()['summary']['teamScores'] == e.scores


def test_team_balance_assignment():
    s = [Seat(f'p{i}', f'P{i}') for i in range(5)]
    e = TabooEngine(s, {})
    teams = [x.team for x in e.seats]
    assert abs(teams.count(0) - teams.count(1)) <= 1
