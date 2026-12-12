import random

import pytest

from app.games.base import GameError, Seat
from app.games.ludo.engine import HOME, LudoEngine, START
from app.games.snakes.engine import LADDERS, SNAKES, SnakesEngine, square_to_rc, validate_board


class FixedRng(random.Random):
    def __init__(self, rolls):
        super().__init__(0)
        self.rolls = list(rolls)

    def randint(self, a, b):
        return self.rolls.pop(0)


def seats(n, bots=0):
    return [Seat(f's{i}', f'P{i}', is_bot=i >= n - bots) for i in range(n)]


# ---------------------------------------------------------------- snakes
def test_board_numbering_alternates():
    assert square_to_rc(1) == (0, 0)
    assert square_to_rc(10) == (0, 9)
    assert square_to_rc(11) == (1, 9)
    assert square_to_rc(20) == (1, 0)
    assert square_to_rc(100) == (9, 0)
    assert validate_board()


def test_ladder_and_snake_transitions():
    e = SnakesEngine(seats(2), {'turnTimer': False}, rng=FixedRng([3, 1]))
    ev = e.apply('s0', {'type': 'roll'}, 0)
    assert ev[0].payload['via'] == 'ladder' and e.positions['s0'] == LADDERS[3]
    e.positions['s1'] = 26
    e.apply('s1', {'type': 'roll'}, 0)
    assert e.positions['s1'] == SNAKES[27]


def test_exact_finish_and_winner():
    e = SnakesEngine(seats(2), {'exactFinish': True, 'turnTimer': False}, rng=FixedRng([5, 1, 2]))
    e.positions['s0'] = 98
    ev = e.apply('s0', {'type': 'roll'}, 0)          # 98+5 overshoots: stay
    assert e.positions['s0'] == 98 and ev[0].payload['via'] == 'overshoot'
    e.apply('s1', {'type': 'roll'}, 0)
    e.apply('s0', {'type': 'roll'}, 0)                 # exact 2
    assert e.positions['s0'] == 100 and e.finished
    assert e.results()['winners'] == ['s0']


def test_non_exact_finish():
    e = SnakesEngine(seats(2), {'exactFinish': False, 'turnTimer': False}, rng=FixedRng([6]))
    e.positions['s0'] = 97
    e.apply('s0', {'type': 'roll'}, 0)
    assert e.positions['s0'] == 100 and e.finished


def test_turn_order_and_rejection():
    e = SnakesEngine(seats(3), {'sixExtraTurn': True, 'turnTimer': False}, rng=FixedRng([6, 2, 4]))
    with pytest.raises(GameError):
        e.apply('s1', {'type': 'roll'}, 0)
    e.apply('s0', {'type': 'roll'}, 0)               # six -> extra roll
    assert e.current_turn() == ['s0']
    e.apply('s0', {'type': 'roll'}, 0)
    assert e.current_turn() == ['s1']


def test_dice_values_in_range():
    e = SnakesEngine(seats(2, bots=2), {'turnTimer': False})
    now = 0
    seen = set()
    for _ in range(400):
        now += 5
        for ev in e.tick(now):
            if ev.name == 'dice_rolled':
                seen.add(ev.payload['value'])
        if e.finished:
            break
    assert seen <= set(range(1, 7)) and len(seen) >= 5


# ---------------------------------------------------------------- ludo
def test_ludo_entry_needs_six():
    e = LudoEngine(seats(2), {'turnTimer': False}, rng=FixedRng([3, 6]))
    ev = e.apply('s0', {'type': 'roll'}, 0)
    assert any(x.name == 'no_moves' for x in ev) and e.current_turn() == ['s1']
    e.apply('s1', {'type': 'roll'}, 0)
    assert e.movable == [0, 1, 2, 3]
    e.apply('s1', {'type': 'move', 'token': 0}, 0)
    assert e.tokens['s1'][0] == 0
    assert e.current_turn() == ['s1']                 # six = extra turn


def test_ludo_capture_and_safe_squares():
    e = LudoEngine(seats(2), {'turnTimer': False}, rng=FixedRng([4, 4]))
    # red (s0) starts at 0, yellow (s1) at 26. Put yellow token on absolute square 30 (r=4)
    e.tokens['s0'][0] = 26          # red r=26 -> abs 26 (yellow's start: safe)
    e.tokens['s1'][0] = 4           # yellow abs 30
    e.apply('s0', {'type': 'roll'}, 0)
    e.apply('s0', {'type': 'move', 'token': 0}, 0)  # red to abs 30 -> capture
    assert e.tokens['s1'][0] == -1
    assert e.last_move['captured'] == [{'seatId': 's1', 'token': 0}]
    assert e.current_turn() == ['s0']               # capture bonus
    # safe square: yellow on its start (abs 26) cannot be captured
    e.tokens['s1'][1] = 0
    e.tokens['s0'][1] = 22
    e.apply('s0', {'type': 'roll'}, 0)
    e.apply('s0', {'type': 'move', 'token': 1}, 0)
    assert e.tokens['s1'][1] == 0


def test_ludo_exact_home_and_win():
    e = LudoEngine(seats(2), {'turnTimer': False}, rng=FixedRng([5, 3, 4]))
    e.tokens['s0'] = [HOME, HOME, HOME, 52]
    e.apply('s0', {'type': 'roll'}, 0)              # 52+5 > 56: no move
    assert e.current_turn() == ['s1']
    e.tokens['s1'] = [-1, -1, -1, 10]
    e.apply('s1', {'type': 'roll'}, 0)
    e.apply('s1', {'type': 'move', 'token': 3}, 0)
    e.apply('s0', {'type': 'roll'}, 0)              # 52+4 = 56 home
    e.apply('s0', {'type': 'move', 'token': 3}, 0)
    assert e.finished and e.results()['winners'] == ['s0']


def test_ludo_three_sixes_forfeit():
    e = LudoEngine(seats(2), {'turnTimer': False}, rng=FixedRng([6, 6, 6]))
    e.tokens['s0'] = [5, -1, -1, -1]
    e.apply('s0', {'type': 'roll'}, 0); e.apply('s0', {'type': 'move', 'token': 0}, 0)
    e.apply('s0', {'type': 'roll'}, 0); e.apply('s0', {'type': 'move', 'token': 0}, 0)
    ev = e.apply('s0', {'type': 'roll'}, 0)
    assert any(x.name == 'turn_forfeited' for x in ev) and e.current_turn() == ['s1']


def test_ludo_invalid_moves_rejected():
    e = LudoEngine(seats(2), {'turnTimer': False}, rng=FixedRng([2]))
    with pytest.raises(GameError):
        e.apply('s0', {'type': 'move', 'token': 0}, 0)     # move before roll
    with pytest.raises(GameError):
        e.apply('s1', {'type': 'roll'}, 0)                 # not your turn


def test_ludo_bots_finish_game():
    e = LudoEngine(seats(4, bots=4), {'turnTimer': False})
    now = 0
    for _ in range(20000):
        now += 3
        e.tick(now)
        if e.finished:
            break
    assert e.finished and len(e.results()['rankings']) == 4
    assert START['red'] == 0
