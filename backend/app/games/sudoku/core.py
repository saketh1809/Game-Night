"""Sudoku core: solver, uniqueness check, human-technique rater, generator,
and the difficulty bank.

Grids are 81-character strings / lists of ints, 0 = empty, row-major.

Difficulty is rated by the *hardest technique a human needs* when always
applying the easiest available technique first (the approach used by tools
such as Sudoku Explainer / HoDoKu), not by counting empty cells:

  level technique                         difficulty
  1     hidden single in a box            Easy
  2     hidden single in a row/column     Easy
  3     naked single                      Medium
  4     locked candidates (pointing/claiming)  Hard
  5     naked / hidden pair               Expert
  6     naked / hidden triple             Expert
  7     X-Wing, XY-Wing                   Master
  8     Swordfish, XYZ-Wing               Master
  9     none of the above suffices (needs chains / trial)   Grandmaster
"""
from __future__ import annotations

import json
import os
import random
from functools import lru_cache
from itertools import combinations

ALL = 0x3FE  # bits 1..9
DIFFICULTIES = ['easy', 'medium', 'hard', 'expert', 'master', 'grandmaster']
TECH_NAMES = {1: 'Hidden single (box)', 2: 'Hidden single (row/column)', 3: 'Naked single',
              4: 'Locked candidates', 5: 'Pair', 6: 'Triple', 7: 'X-Wing / XY-Wing',
              8: 'Swordfish / XYZ-Wing', 9: 'Advanced (chains)'}

ROWS = [[r * 9 + c for c in range(9)] for r in range(9)]
COLS = [[r * 9 + c for r in range(9)] for c in range(9)]
BOXES = [[(br * 3 + r) * 9 + bc * 3 + c for r in range(3) for c in range(3)] for br in range(3) for bc in range(3)]
UNITS = BOXES + ROWS + COLS            # boxes first: box hidden singles are the easiest
PEERS = []
for i in range(81):
    r, c = divmod(i, 9)
    b = (r // 3) * 3 + c // 3
    PEERS.append(sorted((set(ROWS[r]) | set(COLS[c]) | set(BOXES[b])) - {i}))
CELL_UNITS = [[u for u in UNITS if i in u] for i in range(81)]


def bits(mask):
    return [d for d in range(1, 10) if mask >> d & 1]


def popcount(x):
    return bin(x).count('1')


def parse(s):
    return [int(ch) if ch.isdigit() else 0 for ch in s]


def dump(grid):
    return ''.join(str(v) for v in grid)


# ------------------------------------------------------------------ solver
def _candidates(grid):
    cand = [0] * 81
    for i in range(81):
        if grid[i]:
            continue
        m = ALL
        for p in PEERS[i]:
            if grid[p]:
                m &= ~(1 << grid[p])
        cand[i] = m
    return cand


def count_solutions(grid, limit=2):
    """Count solutions up to ``limit`` (MRV backtracking with bitmasks)."""
    g = list(grid)
    rows = [0] * 9
    cols = [0] * 9
    boxes = [0] * 9
    for i, v in enumerate(g):
        if v:
            r, c = divmod(i, 9)
            b = (r // 3) * 3 + c // 3
            bit = 1 << v
            if rows[r] & bit or cols[c] & bit or boxes[b] & bit:
                return 0
            rows[r] |= bit
            cols[c] |= bit
            boxes[b] |= bit
    empties = [i for i in range(81) if not g[i]]
    count = 0
    solution = None

    def rec():
        nonlocal count, solution
        best, best_m, best_n = -1, 0, 10
        for i in empties:
            if g[i]:
                continue
            r, c = divmod(i, 9)
            m = ALL & ~(rows[r] | cols[c] | boxes[(r // 3) * 3 + c // 3])
            n = popcount(m)
            if n < best_n:
                best, best_m, best_n = i, m, n
                if n <= 1:
                    break
        if best == -1:
            count += 1
            if solution is None:
                solution = list(g)
            return count >= limit
        if best_n == 0:
            return False
        r, c = divmod(best, 9)
        b = (r // 3) * 3 + c // 3
        for d in bits(best_m):
            bit = 1 << d
            g[best] = d
            rows[r] |= bit; cols[c] |= bit; boxes[b] |= bit
            if rec():
                return True
            rows[r] &= ~bit; cols[c] &= ~bit; boxes[b] &= ~bit
            g[best] = 0
        return False

    rec()
    count_solutions.last_solution = solution
    return count


def solve(grid):
    n = count_solutions(grid, limit=1)
    return count_solutions.last_solution if n else None


def is_unique(grid):
    return count_solutions(grid, limit=2) == 1


# ------------------------------------------------------------------ human-style rater
class LogicSolver:
    """Applies human techniques; every step records (level, description, cell, value)."""

    def __init__(self, grid):
        self.grid = list(grid)
        self.cand = _candidates(self.grid)

    def place(self, i, d):
        self.grid[i] = d
        self.cand[i] = 0
        bit = ~(1 << d)
        for p in PEERS[i]:
            self.cand[p] &= bit

    def eliminate(self, cells, mask):
        changed = False
        for i in cells:
            if self.cand[i] & mask:
                self.cand[i] &= ~mask
                changed = True
        return changed

    # --- singles
    def hidden_single(self, units, level):
        for u in units:
            for d in range(1, 10):
                spots = [i for i in u if self.cand[i] >> d & 1]
                if len(spots) == 1 and not any(self.grid[i] == d for i in u):
                    return level, spots[0], d
        return None

    def naked_single(self):
        for i in range(81):
            if not self.grid[i] and popcount(self.cand[i]) == 1:
                return 3, i, bits(self.cand[i])[0]
        return None

    def next_placement(self):
        return (self.hidden_single(BOXES, 1) or self.hidden_single(ROWS + COLS, 2)
                or self.naked_single())

    # --- eliminations
    def locked_candidates(self):
        for b in BOXES:
            for d in range(1, 10):
                spots = [i for i in b if self.cand[i] >> d & 1]
                if len(spots) < 2:
                    continue
                for line in ROWS + COLS:
                    if all(i in line for i in spots):
                        if self.eliminate([i for i in line if i not in b], 1 << d):
                            return True
        for line in ROWS + COLS:
            for d in range(1, 10):
                spots = [i for i in line if self.cand[i] >> d & 1]
                if len(spots) < 2:
                    continue
                for b in BOXES:
                    if all(i in b for i in spots):
                        if self.eliminate([i for i in b if i not in line], 1 << d):
                            return True
        return False

    def subsets(self, size):
        for u in UNITS:
            empty = [i for i in u if not self.grid[i]]
            if len(empty) <= size:
                continue
            # naked
            for combo in combinations([i for i in empty if 2 <= popcount(self.cand[i]) <= size], size):
                m = 0
                for i in combo:
                    m |= self.cand[i]
                if popcount(m) == size and self.eliminate([i for i in empty if i not in combo], m):
                    return True
            # hidden
            digits = [d for d in range(1, 10) if any(self.cand[i] >> d & 1 for i in empty)]
            for dset in combinations(digits, size):
                cells = {i for i in empty for d in dset if self.cand[i] >> d & 1}
                if len(cells) == size:
                    keep = sum(1 << d for d in dset)
                    changed = False
                    for i in cells:
                        if self.cand[i] & ~keep:
                            self.cand[i] &= keep
                            changed = True
                    if changed:
                        return True
        return False

    def fish(self, size):
        for d in range(1, 10):
            bit = 1 << d
            for base, cover in ((ROWS, COLS), (COLS, ROWS)):
                lines = []
                for li, line in enumerate(base):
                    pos = [k for k, i in enumerate(line) if self.cand[i] & bit]
                    if 2 <= len(pos) <= size:
                        lines.append((li, pos))
                for combo in combinations(lines, size):
                    covers = set()
                    for _, pos in combo:
                        covers.update(pos)
                    if len(covers) != size:
                        continue
                    base_idx = {li for li, _ in combo}
                    targets = [cover[k][j] for k in covers for j in range(9) if j not in base_idx]
                    if self.eliminate(targets, bit):
                        return True
        return False

    def xy_wing(self):
        bivalue = [i for i in range(81) if popcount(self.cand[i]) == 2]
        for pivot in bivalue:
            x, y = bits(self.cand[pivot])
            peers = [p for p in PEERS[pivot] if p in set(bivalue)]
            for a in peers:
                ca = self.cand[a]
                if not ca & (1 << x) or ca & (1 << y):
                    continue
                z_mask = ca & ~(1 << x)
                for b in peers:
                    if b == a or self.cand[b] != ((1 << y) | z_mask):
                        continue
                    common = set(PEERS[a]) & set(PEERS[b])
                    if self.eliminate([i for i in common if i != pivot], z_mask):
                        return True
        return False

    def xyz_wing(self):
        for pivot in range(81):
            if popcount(self.cand[pivot]) != 3:
                continue
            pm = self.cand[pivot]
            bi = [p for p in PEERS[pivot] if popcount(self.cand[p]) == 2 and self.cand[p] & pm == self.cand[p]]
            for a, b in combinations(bi, 2):
                if self.cand[a] | self.cand[b] != pm or self.cand[a] == self.cand[b]:
                    continue
                z = self.cand[a] & self.cand[b]
                common = set(PEERS[a]) & set(PEERS[b]) & set(PEERS[pivot])
                if self.eliminate(list(common), z):
                    return True
        return False

    def rate(self):
        """Return (max_level, steps). level 9 = not solvable by these techniques."""
        max_level, steps = 0, 0
        elim = [(4, self.locked_candidates), (5, lambda: self.subsets(2)), (6, lambda: self.subsets(3)),
                (7, lambda: self.fish(2)), (7, self.xy_wing), (8, lambda: self.fish(3)), (8, self.xyz_wing)]
        while 0 in self.grid:
            if any(not self.grid[i] and not self.cand[i] for i in range(81)):
                return 99, steps            # contradiction: invalid puzzle
            step = self.next_placement()
            if step:
                lvl, i, d = step
                self.place(i, d)
                max_level = max(max_level, lvl)
                steps += 1
                continue
            for lvl, fn in elim:
                if fn():
                    max_level = max(max_level, lvl)
                    break
            else:
                return 9, steps
        return max_level, steps


def rate(grid):
    return LogicSolver(grid).rate()


def level_to_difficulty(level, givens):
    if level <= 2:
        return 'easy'
    if level == 3:
        return 'medium'
    if level == 4:
        return 'hard'
    if level in (5, 6):
        return 'expert'
    if level in (7, 8):
        return 'master'
    return 'grandmaster'


def find_hint(grid, solution=None):
    """Next human step for a hint: a placement with an explanation, or a revealed cell."""
    ls = LogicSolver(grid)
    step = ls.next_placement()
    if step:
        lvl, i, d = step
        r, c = divmod(i, 9)
        unit = {1: 'box', 2: 'row or column', 3: 'cell'}[lvl]
        why = (f'{d} can only go in this cell of its {unit}.' if lvl < 3
               else f'Every other number is already used in this cell\'s row, column or box, so it must be {d}.')
        return {'cell': i, 'value': d, 'technique': TECH_NAMES[lvl], 'explanation': why, 'row': r, 'col': c}
    if solution:
        empty = [i for i in range(81) if not grid[i]]
        if empty:
            i = empty[0]
            return {'cell': i, 'value': solution[i], 'technique': 'Reveal',
                    'explanation': 'No simple single is available here, so this cell is revealed.',
                    'row': i // 9, 'col': i % 9}
    return None


# ------------------------------------------------------------------ generator
def random_solution(rng):
    g = [0] * 81
    digits = list(range(1, 10))
    # fill the three independent diagonal boxes, then solve the rest randomly
    for b in (0, 4, 8):
        rng.shuffle(digits)
        for k, i in enumerate(BOXES[b]):
            g[i] = digits[k]

    def rec(pos):
        if pos == 81:
            return True
        if g[pos]:
            return rec(pos + 1)
        opts = [d for d in range(1, 10) if all(g[p] != d for p in PEERS[pos])]
        rng.shuffle(opts)
        for d in opts:
            g[pos] = d
            if rec(pos + 1):
                return True
        g[pos] = 0
        return False

    rec(0)
    return g


def generate(rng=None, min_givens=17, symmetric=True):
    """Generate a uniquely-solvable puzzle by removing clues from a random solution."""
    rng = rng or random.Random()
    sol = random_solution(rng)
    puzzle = list(sol)
    order = list(range(41)) if symmetric else list(range(81))
    rng.shuffle(order)
    givens = 81
    for i in order:
        pair = {i, 80 - i} if symmetric else {i}
        if givens - len(pair) < min_givens:
            continue
        saved = {j: puzzle[j] for j in pair}
        for j in pair:
            puzzle[j] = 0
        if count_solutions(puzzle, 2) != 1:
            for j, v in saved.items():
                puzzle[j] = v
        else:
            givens -= len(pair)
    return puzzle, sol


def generate_for(difficulty, rng=None, attempts=400):
    """Generate on the fly for a difficulty (used when the bank is missing)."""
    rng = rng or random.Random()
    target = DIFFICULTIES.index(difficulty)
    for _ in range(attempts):
        p, s = generate(rng)
        if difficulty in ('easy', 'medium'):
            # add clues back to make easy puzzles friendlier
            extra = {'easy': 38, 'medium': 30}[difficulty]
            empties = [i for i in range(81) if not p[i]]
            rng.shuffle(empties)
            while 81 - p.count(0) < extra and empties:
                i = empties.pop()
                p[i] = s[i]
        lvl, _ = rate(p)
        if DIFFICULTIES.index(level_to_difficulty(lvl, 81 - p.count(0))) == target:
            return p, s
    raise RuntimeError(f'Could not generate a {difficulty} puzzle')


# ------------------------------------------------------------------ bank + transforms
BANK_PATH = os.environ.get('SUDOKU_BANK', os.path.join(os.path.dirname(__file__), '..', '..', '..', '..', 'shared', 'sudoku_bank.json'))


@lru_cache(maxsize=1)
def load_bank():
    for path in (BANK_PATH, os.path.join(os.path.dirname(__file__), 'sudoku_bank.json')):
        if os.path.exists(path):
            with open(path) as f:
                return json.load(f)
    return None


def transform(puzzle, solution, rng):
    """Apply a random validity- and difficulty-preserving symmetry:
    digit relabelling, row/column swaps within bands, band/stack swaps, transpose."""
    digits = list(range(1, 10))
    rng.shuffle(digits)
    relabel = {0: 0, **{d: digits[d - 1] for d in range(1, 10)}}

    def perm3():
        bands = [0, 1, 2]
        rng.shuffle(bands)
        out = []
        for b in bands:
            inner = [0, 1, 2]
            rng.shuffle(inner)
            out += [b * 3 + k for k in inner]
        return out

    rows, cols = perm3(), perm3()
    transpose = rng.random() < 0.5

    def apply(g):
        out = [0] * 81
        for r in range(9):
            for c in range(9):
                v = relabel[g[rows[r] * 9 + cols[c]]]
                if transpose:
                    out[c * 9 + r] = v
                else:
                    out[r * 9 + c] = v
        return out

    return apply(puzzle), apply(solution)


def new_puzzle(difficulty, rng=None):
    """Return (puzzle, solution) of the requested difficulty."""
    if difficulty not in DIFFICULTIES:
        raise ValueError('Unknown difficulty')
    rng = rng or random.SystemRandom()  # not stored on the engine
    bank = load_bank()
    if bank and bank.get(difficulty):
        entry = rng.choice(bank[difficulty])
        return transform(parse(entry['p']), parse(entry['s']), rng)
    return generate_for(difficulty, rng)
