"""A small chess computer: iterative-deepening alpha-beta with piece-square
tables, capture ordering and a short quiescence search. Strength is set by
search depth, a time budget and (on easy) a little randomness."""
from __future__ import annotations

import random
import time

from .core import Position

VALUE = {'P': 100, 'N': 320, 'B': 330, 'R': 500, 'Q': 900, 'K': 0}
# Piece-square tables from White's point of view, a8 first (index = (7-rank)*8+file).
PST = {
    'P': [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10,
          5, 5, 10, 25, 25, 10, 5, 5, 0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5,
          5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
    'N': [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30,
          -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30,
          -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
    'B': [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10,
          -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10,
          -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
    'R': [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5,
          -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
    'Q': [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10,
          -5, 0, 5, 5, 5, 5, 0, -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10,
          -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
    'K': [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30,
          -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10,
          20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
}
MATE = 100000
LEVELS = {
    'easy': {'depth': 1, 'time': 0.3, 'noise': 120, 'blunder': 0.2},
    'medium': {'depth': 2, 'time': 0.8, 'noise': 25},
    'hard': {'depth': 4, 'time': 2.0, 'noise': 0},
}


class _Timeout(Exception):
    pass


def evaluate(pos: Position) -> int:
    """Score from the side to move's point of view."""
    score = 0
    for s, p in enumerate(pos.board):
        if not p:
            continue
        t = p.upper()
        if p.isupper():
            score += VALUE[t] + PST[t][(7 - s // 8) * 8 + s % 8]
        else:
            score -= VALUE[t] + PST[t][(s // 8) * 8 + s % 8]
    return score if pos.turn == 'w' else -score


def _order(pos, moves):
    b = pos.board

    def k(m):
        cap = b[m[1]]
        return -(VALUE[cap.upper()] * 10 - VALUE[b[m[0]].upper()] if cap else 0) - (900 if m[2] == 'q' else 0)
    return sorted(moves, key=k)


class Searcher:
    def __init__(self, deadline: float):
        self.deadline = deadline
        self.nodes = 0

    def check_time(self):
        self.nodes += 1
        if self.nodes % 256 == 0 and time.time() > self.deadline:
            raise _Timeout()

    def quiesce(self, pos, alpha, beta, depth=0):
        self.check_time()
        stand = evaluate(pos)
        if stand >= beta:
            return beta
        alpha = max(alpha, stand)
        if depth > 3:
            return alpha
        caps = [m for m in pos.legal_moves() if pos.board[m[1]] or m[2]]
        for m in _order(pos, caps):
            nxt = pos.copy()
            nxt.push(m)
            sc = -self.quiesce(nxt, -beta, -alpha, depth + 1)
            if sc >= beta:
                return beta
            alpha = max(alpha, sc)
        return alpha

    def search(self, pos, depth, alpha, beta, ply):
        self.check_time()
        moves = pos.legal_moves()
        if not moves:
            return -MATE + ply if pos.in_check() else 0
        if pos.halfmove >= 100 or pos.insufficient_material():
            return 0
        if depth <= 0:
            return self.quiesce(pos, alpha, beta)
        for m in _order(pos, moves):
            nxt = pos.copy()
            nxt.push(m)
            sc = -self.search(nxt, depth - 1, -beta, -alpha, ply + 1)
            if sc >= beta:
                return beta
            alpha = max(alpha, sc)
        return alpha


def choose_move(pos: Position, level: str = 'medium', rng: random.Random | None = None):
    rng = rng or random.Random()
    cfg = LEVELS.get(level, LEVELS['medium'])
    moves = pos.legal_moves()
    if not moves:
        return None
    if len(moves) == 1:
        return moves[0]
    if rng.random() < cfg.get('blunder', 0):
        return rng.choice(moves)
    deadline = time.time() + cfg['time']
    s = Searcher(deadline)
    best = moves[0]
    ordered = _order(pos, moves)
    for depth in range(1, cfg['depth'] + 1):
        scored = []
        try:
            alpha = -MATE * 2
            for m in ordered:
                nxt = pos.copy()
                nxt.push(m)
                noise = cfg['noise']
                bound = alpha - noise
                sc = -s.search(nxt, depth - 1, -MATE * 2, -bound, 1)
                if sc <= bound:
                    val = sc - noise - 1               # fail-low: clearly worse than the best so far
                elif abs(sc) > MATE - 1000 or not noise:
                    val = sc
                else:
                    val = sc + rng.randint(-noise, noise)
                scored.append((val, m))
                alpha = max(alpha, sc)
        except _Timeout:
            if depth == 1 and scored:
                best = max(scored, key=lambda x: x[0])[1]
            break
        scored.sort(key=lambda x: -x[0])
        best = scored[0][1]
        ordered = [m for _, m in scored] + [m for m in ordered if m not in {x[1] for x in scored}]
        if abs(scored[0][0]) > MATE - 100:
            break
    return best
