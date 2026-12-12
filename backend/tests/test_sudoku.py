import random

import pytest

from app.games.base import GameError, Seat
from app.games.sudoku import core
from app.games.sudoku.engine import SudokuEngine


def test_bank_has_all_levels_with_unique_solutions():
    bank = core.load_bank()
    assert bank, 'shared/sudoku_bank.json missing'
    for d in core.DIFFICULTIES:
        assert len(bank[d]) >= 20, d
        for entry in bank[d][:15]:
            p = core.parse(entry['p'])
            assert core.count_solutions(p, 2) == 1
            assert core.solve(p) == core.parse(entry['s'])


@pytest.mark.parametrize('difficulty', core.DIFFICULTIES)
def test_difficulty_classification_matches_rater(difficulty):
    rng = random.Random(7)
    for _ in range(5):
        p, s = core.new_puzzle(difficulty, rng)
        assert core.is_unique(p)
        level, _ = core.rate(p)
        assert core.level_to_difficulty(level, 81 - p.count(0)) == difficulty


def test_difficulty_levels_are_meaningfully_ordered():
    rng = random.Random(1)
    levels = []
    for d in core.DIFFICULTIES:
        lv = [core.rate(core.new_puzzle(d, rng)[0])[0] for _ in range(4)]
        levels.append(max(lv))
    assert levels == sorted(levels)
    assert levels[0] <= 2 and levels[-1] == 9


def test_transform_preserves_validity_and_rating():
    rng = random.Random(3)
    e = core.load_bank()['hard'][0]
    p, s = core.parse(e['p']), core.parse(e['s'])
    for _ in range(5):
        tp, ts = core.transform(p, s, rng)
        assert core.solve(tp) == ts and core.is_unique(tp)
        assert core.rate(tp)[0] == core.rate(p)[0]


def test_generator_unique():
    p, s = core.generate(random.Random(11))
    assert core.is_unique(p) and core.solve(p) == s


def test_hint_finds_valid_single():
    e = core.load_bank()['easy'][0]
    p, s = core.parse(e['p']), core.parse(e['s'])
    h = core.find_hint(p, s)
    assert h and s[h['cell']] == h['value'] and p[h['cell']] == 0


def seats(n):
    return [Seat(f's{i}', f'P{i}') for i in range(n)]


def puzzle():
    e = core.load_bank()['easy'][0]
    return core.parse(e['p']), core.parse(e['s'])


def test_competitive_hides_solution_and_other_boards():
    e = SudokuEngine(seats(2), {'mode': 'competitive'}, puzzle=puzzle())
    p, s = e.puzzle, e.solution
    cell = p.index(0)
    e.apply('s0', {'type': 'place', 'cell': cell, 'value': s[cell]}, 1.0)
    v1 = e.view_for('s1')
    assert 'solution' not in v1
    assert v1['board']['entries'] == {}                      # s1 cannot see s0's numbers
    assert v1['players'][0]['progress'] > 0                  # but sees progress
    v0 = e.view_for('s0')
    assert v0['board']['entries'][str(cell)]['ok'] is True


def test_placement_mistakes_and_given_cells():
    e = SudokuEngine(seats(1), {'mode': 'competitive'}, puzzle=puzzle())
    p, s = e.puzzle, e.solution
    given = next(i for i in range(81) if p[i])
    with pytest.raises(GameError):
        e.apply('s0', {'type': 'place', 'cell': given, 'value': 1}, 0)
    cell = p.index(0)
    wrong = s[cell] % 9 + 1
    e.apply('s0', {'type': 'place', 'cell': cell, 'value': wrong}, 0)
    assert e.boards['s0'].mistakes == 1
    e.apply('s0', {'type': 'erase', 'cell': cell}, 0)
    e.apply('s0', {'type': 'place', 'cell': cell, 'value': s[cell]}, 0)
    with pytest.raises(GameError):
        e.apply('s0', {'type': 'erase', 'cell': cell}, 0)    # correct numbers stay


def test_first_to_finish_wins_and_server_validates():
    e = SudokuEngine(seats(2), {'mode': 'competitive', 'hints': 2}, puzzle=puzzle())
    p, s = e.puzzle, e.solution
    e.apply('s0', {'type': 'hint'}, 0)
    assert e.boards['s0'].hints == 1
    for i in range(81):
        if p[i] == 0 and i not in e.boards['s0'].entries:
            e.apply('s0', {'type': 'place', 'cell': i, 'value': s[i]}, 10)
    assert e.finished
    r = e.results()
    assert r['winners'] == ['s0'] and r['rankings'][0] == 's0'
    assert 'solution' in e.view_for('s1')                    # revealed only after the game


def test_coop_shared_board_and_locks():
    e = SudokuEngine(seats(2), {'mode': 'coop'}, puzzle=puzzle())
    p, s = e.puzzle, e.solution
    cell = p.index(0)
    e.apply('s0', {'type': 'select', 'cell': cell}, 100.0)
    with pytest.raises(GameError):
        e.apply('s1', {'type': 'place', 'cell': cell, 'value': s[cell]}, 101.0)
    e.apply('s0', {'type': 'note', 'cell': cell, 'value': 3}, 101.0)
    assert e.view_for('s1')['board']['notes'][str(cell)] == [3]
    e.apply('s1', {'type': 'place', 'cell': cell, 'value': s[cell]}, 106.0)  # lock expired
    assert e.view_for('s0')['board']['entries'][str(cell)]['by'] == 's1'


def test_hint_limit():
    e = SudokuEngine(seats(1), {'hints': 1}, puzzle=puzzle())
    e.apply('s0', {'type': 'hint'}, 0)
    with pytest.raises(GameError):
        e.apply('s0', {'type': 'hint'}, 0)


def test_hint_cooldown_20_seconds():
    e = SudokuEngine(seats(1), {'hints': 3}, puzzle=puzzle())
    e.apply('s0', {'type': 'hint'}, 100)
    assert e.view_for('s0')['board']['hintReadyAt'] == 120000
    with pytest.raises(GameError, match='Next hint'):
        e.apply('s0', {'type': 'hint'}, 110)
    e.apply('s0', {'type': 'hint'}, 120.5)
    assert e.boards['s0'].hints == 2
