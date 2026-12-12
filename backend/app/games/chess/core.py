"""Pure chess rules: board, legal moves, SAN, game-end detection.

Squares are 0..63 with a1 = 0, h1 = 7, a8 = 56. Pieces are single characters:
upper case for White (PNBRQK), lower case for Black. Empty squares are ''.
Moves are tuples (from, to, promotion) where promotion is '' or one of 'qrbn'.
"""
from __future__ import annotations

FILES = 'abcdefgh'
START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
KNIGHT = [(1, 2), (2, 1), (2, -1), (1, -2), (-1, -2), (-2, -1), (-2, 1), (-1, 2)]
KING = [(1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1)]
ROOK_DIRS = [(1, 0), (-1, 0), (0, 1), (0, -1)]
BISHOP_DIRS = [(1, 1), (1, -1), (-1, 1), (-1, -1)]


def sq(name: str) -> int:
    return FILES.index(name[0]) + 8 * (int(name[1]) - 1)


def name(s: int) -> str:
    return FILES[s % 8] + str(s // 8 + 1)


def color_of(p: str) -> str:
    return 'w' if p.isupper() else 'b'


def uci(m) -> str:
    return name(m[0]) + name(m[1]) + (m[2] or '')


class Position:
    __slots__ = ('board', 'turn', 'castling', 'ep', 'halfmove', 'fullmove')

    def __init__(self, fen: str = START_FEN):
        parts = fen.split()
        rows = parts[0].split('/')
        self.board = [''] * 64
        for i, row in enumerate(rows):
            rank = 7 - i
            f = 0
            for ch in row:
                if ch.isdigit():
                    f += int(ch)
                else:
                    self.board[rank * 8 + f] = ch
                    f += 1
        self.turn = parts[1]
        self.castling = '' if parts[2] == '-' else parts[2]
        self.ep = None if parts[3] == '-' else sq(parts[3])
        self.halfmove = int(parts[4]) if len(parts) > 4 else 0
        self.fullmove = int(parts[5]) if len(parts) > 5 else 1

    def copy(self) -> 'Position':
        p = Position.__new__(Position)
        p.board = self.board[:]
        p.turn, p.castling, p.ep, p.halfmove, p.fullmove = self.turn, self.castling, self.ep, self.halfmove, self.fullmove
        return p

    def fen(self) -> str:
        rows = []
        for rank in range(7, -1, -1):
            row, empty = '', 0
            for f in range(8):
                p = self.board[rank * 8 + f]
                if p:
                    row += (str(empty) if empty else '') + p
                    empty = 0
                else:
                    empty += 1
            rows.append(row + (str(empty) if empty else ''))
        return f"{'/'.join(rows)} {self.turn} {self.castling or '-'} {name(self.ep) if self.ep is not None else '-'} {self.halfmove} {self.fullmove}"

    def key(self) -> str:
        """Repetition key: placement, side to move, castling and en passant."""
        return ' '.join(self.fen().split()[:4])

    # ------------------------------------------------------------------ attacks
    def attacked(self, s: int, by: str) -> bool:
        b = self.board
        f, r = s % 8, s // 8
        # pawns
        dr = -1 if by == 'w' else 1
        pawn = 'P' if by == 'w' else 'p'
        for df in (-1, 1):
            ff, rr = f + df, r + dr
            if 0 <= ff < 8 and 0 <= rr < 8 and b[rr * 8 + ff] == pawn:
                return True
        knight, king = ('N', 'K') if by == 'w' else ('n', 'k')
        for df, d in KNIGHT:
            ff, rr = f + df, r + d
            if 0 <= ff < 8 and 0 <= rr < 8 and b[rr * 8 + ff] == knight:
                return True
        for df, d in KING:
            ff, rr = f + df, r + d
            if 0 <= ff < 8 and 0 <= rr < 8 and b[rr * 8 + ff] == king:
                return True
        rq = ('R', 'Q') if by == 'w' else ('r', 'q')
        bq = ('B', 'Q') if by == 'w' else ('b', 'q')
        for dirs, hits in ((ROOK_DIRS, rq), (BISHOP_DIRS, bq)):
            for df, d in dirs:
                ff, rr = f + df, r + d
                while 0 <= ff < 8 and 0 <= rr < 8:
                    p = b[rr * 8 + ff]
                    if p:
                        if p in hits:
                            return True
                        break
                    ff += df
                    rr += d
        return False

    def king_square(self, color: str) -> int:
        k = 'K' if color == 'w' else 'k'
        return self.board.index(k)

    def in_check(self, color: str | None = None) -> bool:
        color = color or self.turn
        return self.attacked(self.king_square(color), 'b' if color == 'w' else 'w')

    # ------------------------------------------------------------------ moves
    def pseudo_moves(self):
        b, me = self.board, self.turn
        out = []
        for s, p in enumerate(b):
            if not p or color_of(p) != me:
                continue
            f, r = s % 8, s // 8
            t = p.upper()
            if t == 'P':
                d = 1 if me == 'w' else -1
                start, last = (1, 7) if me == 'w' else (6, 0)
                r1 = r + d
                if 0 <= r1 < 8 and not b[r1 * 8 + f]:
                    self._pawn_add(out, s, r1 * 8 + f, r1 == last)
                    if r == start and not b[(r + 2 * d) * 8 + f]:
                        out.append((s, (r + 2 * d) * 8 + f, ''))
                for df in (-1, 1):
                    ff = f + df
                    if 0 <= ff < 8 and 0 <= r1 < 8:
                        to = r1 * 8 + ff
                        if (b[to] and color_of(b[to]) != me) or to == self.ep:
                            self._pawn_add(out, s, to, r1 == last)
            elif t in 'NK':
                for df, d in (KNIGHT if t == 'N' else KING):
                    ff, rr = f + df, r + d
                    if 0 <= ff < 8 and 0 <= rr < 8:
                        q = b[rr * 8 + ff]
                        if not q or color_of(q) != me:
                            out.append((s, rr * 8 + ff, ''))
                if t == 'K':
                    self._castles(out, s)
            else:
                dirs = ROOK_DIRS if t == 'R' else BISHOP_DIRS if t == 'B' else ROOK_DIRS + BISHOP_DIRS
                for df, d in dirs:
                    ff, rr = f + df, r + d
                    while 0 <= ff < 8 and 0 <= rr < 8:
                        q = b[rr * 8 + ff]
                        if q:
                            if color_of(q) != me:
                                out.append((s, rr * 8 + ff, ''))
                            break
                        out.append((s, rr * 8 + ff, ''))
                        ff += df
                        rr += d
        return out

    @staticmethod
    def _pawn_add(out, s, to, promo):
        if promo:
            out.extend((s, to, x) for x in 'qrbn')
        else:
            out.append((s, to, ''))

    def _castles(self, out, s):
        me, b = self.turn, self.board
        opp = 'b' if me == 'w' else 'w'
        home = 4 if me == 'w' else 60
        if s != home or self.attacked(s, opp):
            return
        k, q = ('K', 'Q') if me == 'w' else ('k', 'q')
        rook = 'R' if me == 'w' else 'r'
        if k in self.castling and b[home + 3] == rook and not b[home + 1] and not b[home + 2] \
                and not self.attacked(home + 1, opp) and not self.attacked(home + 2, opp):
            out.append((s, home + 2, ''))
        if q in self.castling and b[home - 4] == rook and not b[home - 1] and not b[home - 2] and not b[home - 3] \
                and not self.attacked(home - 1, opp) and not self.attacked(home - 2, opp):
            out.append((s, home - 2, ''))

    def legal_moves(self):
        me = self.turn
        res = []
        for m in self.pseudo_moves():
            p = self.copy()
            p.push(m)
            if not p.attacked(p.king_square(me), p.turn):
                res.append(m)
        return res

    def push(self, m):
        """Play a move (assumed pseudo-legal). Returns the captured piece ('' if none)."""
        fr, to, promo = m
        b = self.board
        p = b[fr]
        me = self.turn
        captured = b[to]
        if p.upper() == 'P' and to == self.ep and not captured:
            cap_sq = to - 8 if me == 'w' else to + 8
            captured = b[cap_sq]
            b[cap_sq] = ''
        b[to] = (promo.upper() if me == 'w' else promo) if promo else p
        b[fr] = ''
        if p.upper() == 'K' and abs(to - fr) == 2:
            if to > fr:
                b[fr + 1], b[fr + 3] = b[fr + 3], ''
            else:
                b[fr - 1], b[fr - 4] = b[fr - 4], ''
        # castling rights
        lost = ''
        for corner, right in ((0, 'Q'), (7, 'K'), (56, 'q'), (63, 'k')):
            if fr == corner or to == corner:
                lost += right
        if p == 'K':
            lost += 'KQ'
        elif p == 'k':
            lost += 'kq'
        if lost:
            self.castling = ''.join(c for c in self.castling if c not in lost)
        self.ep = (fr + to) // 2 if p.upper() == 'P' and abs(to - fr) == 16 else None
        self.halfmove = 0 if (p.upper() == 'P' or captured) else self.halfmove + 1
        if me == 'b':
            self.fullmove += 1
        self.turn = 'b' if me == 'w' else 'w'
        return captured

    def insufficient_material(self) -> bool:
        pieces = [(p, s) for s, p in enumerate(self.board) if p and p.upper() != 'K']
        if not pieces:
            return True
        if any(p.upper() in 'PRQ' for p, _ in pieces):
            return False
        if len(pieces) == 1:
            return True          # K+B or K+N vs K
        # only bishops, all on the same colour squares
        if all(p.upper() == 'B' for p, _ in pieces):
            colors = {((s % 8) + (s // 8)) % 2 for _, s in pieces}
            return len(colors) == 1
        return False

    # ------------------------------------------------------------------ notation
    def san(self, m, legal=None) -> str:
        fr, to, promo = m
        p = self.board[fr]
        t = p.upper()
        if t == 'K' and abs(to - fr) == 2:
            s = 'O-O' if to > fr else 'O-O-O'
        else:
            capture = bool(self.board[to]) or (t == 'P' and to == self.ep)
            if t == 'P':
                s = (FILES[fr % 8] + 'x' if capture else '') + name(to)
                if promo:
                    s += '=' + promo.upper()
            else:
                legal = legal if legal is not None else self.legal_moves()
                rivals = [x for x in legal if x[1] == to and x[0] != fr and self.board[x[0]] == p]
                dis = ''
                if rivals:
                    if all(x[0] % 8 != fr % 8 for x in rivals):
                        dis = FILES[fr % 8]
                    elif all(x[0] // 8 != fr // 8 for x in rivals):
                        dis = str(fr // 8 + 1)
                    else:
                        dis = name(fr)
                s = t + dis + ('x' if capture else '') + name(to)
        nxt = self.copy()
        nxt.push(m)
        if nxt.in_check():
            s += '#' if not nxt.legal_moves() else '+'
        return s

    def parse_uci(self, text: str):
        text = (text or '').strip().lower()
        if len(text) not in (4, 5):
            return None
        try:
            m = (sq(text[:2]), sq(text[2:4]), text[4:] if len(text) == 5 else '')
        except (ValueError, IndexError):
            return None
        return m
