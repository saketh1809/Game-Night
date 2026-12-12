"""Chess rules, the computer player, and spectators over Socket.IO."""
import pickle

import pytest

from app.games.base import GameError, Seat
from app.games.chess.core import Position
from app.games.chess.engine import ChessEngine
from app.games.chess.bot import choose_move


def perft(p, d):
    if d == 0:
        return 1
    n = 0
    for m in p.legal_moves():
        q = p.copy()
        q.push(m)
        n += perft(q, d - 1)
    return n


@pytest.mark.parametrize('fen,depth,nodes', [
    ('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 3, 8902),
    ('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 2, 2039),   # castling, ep, pins
    ('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 4, 43238),
    ('r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 3, 9467),       # promotions
])
def test_perft(fen, depth, nodes):
    assert perft(Position(fen), depth) == nodes


def engine(**settings):
    return ChessEngine([Seat('a', 'A'), Seat('b', 'B')], settings)


def play(e, *moves):
    for mv in moves:
        e.apply(e.current_turn()[0], {'type': 'move', 'uci': mv}, 0)


def test_fools_mate_and_san():
    e = engine()
    play(e, 'f2f3', 'e7e5', 'g2g4', 'd8h4')
    assert e.finished and e.result == {'winner': 'b', 'reason': 'checkmate'}
    assert e.view_for('a')['moves'] == ['f3', 'e5', 'g4', 'Qh4#']
    assert e.results()['winners'] == ['b']


def test_illegal_and_out_of_turn_rejected():
    e = engine()
    with pytest.raises(GameError):
        e.apply('b', {'type': 'move', 'uci': 'e7e5'}, 0)
    with pytest.raises(GameError):
        e.apply('a', {'type': 'move', 'uci': 'e2e5'}, 0)
    assert e.view_for('b')['legal'] == []           # only the side to move sees its moves
    assert len(e.view_for('a')['legal']) == 20
    assert e.view_for(None)['spectator'] is True


def test_castling_en_passant_promotion():
    e = engine()
    play(e, 'e2e4', 'a7a6', 'e4e5', 'd7d5', 'e5d6')          # en passant
    assert e.pos.board[35] == '' and e.captured['w'] == ['p']
    e = engine()
    play(e, 'g1f3', 'a7a6', 'g2g3', 'a6a5', 'f1g2', 'a5a4', 'e1g1')
    assert e.history[-1]['san'] == 'O-O' and e.pos.board[5] == 'R'
    e = ChessEngine([Seat('a', 'A'), Seat('b', 'B')], {})
    e.pos = Position('8/P6k/8/8/8/8/8/K7 w - - 0 1')
    e._legal = e.pos.legal_moves()
    e.apply('a', {'type': 'move', 'uci': 'a7a8'}, 0)        # auto-queen
    assert e.pos.board[56] == 'Q'


def test_draws_resign_and_offer():
    e = engine()
    play(e, 'g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8')
    assert e.finished and e.result['reason'] == 'threefold repetition'
    e = engine()
    e.apply('a', {'type': 'offer_draw'}, 0)
    with pytest.raises(GameError):
        e.apply('a', {'type': 'accept_draw'}, 0)
    e.apply('b', {'type': 'accept_draw'}, 0)
    assert e.result == {'winner': None, 'reason': 'agreement'} and e.results()['winners'] == []
    e = engine()
    e.apply('b', {'type': 'resign'}, 0)
    assert e.result['winner'] == 'w'


def test_clock_timeout():
    e = engine(minutes=1)
    play(e, 'e2e4')                       # black's clock starts now (t=0)
    assert e.tick(30) == [] and not e.finished
    e.tick(61)
    assert e.finished and e.result == {'winner': 'w', 'reason': 'timeout'}


def test_bot_finds_mate_and_engine_pickles():
    p = Position('r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 0 1')
    assert choose_move(p, 'medium') == (21, 53, '')       # Qxf7#
    e = engine(hostColor='black')
    assert e.colors == {'a': 'b', 'b': 'w'}
    clone = pickle.loads(pickle.dumps(e))
    assert clone.pos.fen() == e.pos.fen()


def test_undo_only_against_computer():
    e = ChessEngine([Seat('a', 'A'), Seat('c', 'CPU', is_bot=True)], {})
    play(e, 'e2e4')
    e.apply('c', {'type': 'move', 'uci': 'e7e5'}, 0)
    e.apply('a', {'type': 'undo'}, 0)
    assert e.pos.fen().startswith('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w')
    h = engine()
    play(h, 'e2e4')
    with pytest.raises(GameError):
        h.apply('a', {'type': 'undo'}, 0)


# ---------------------------------------------------------------- over the socket
def test_online_chess_with_spectator(device):
    a, b, c = device('A'), device('B'), device('C')
    ack = a.emit('create_room', {'gameType': 'chess', 'mode': 'online', 'name': 'A'})
    code = ack['room']['code']
    assert b.emit('join_room', {'code': code, 'name': 'B'})['ok']
    j = c.emit('join_room', {'code': code, 'name': 'C'})        # room full -> watches
    assert j['ok'] and j['room']['spectating'] is True
    assert len(j['room']['members']) == 2 and len(j['room']['spectators']) == 1
    b.emit('player_ready', {'code': code})
    assert a.emit('start_game', {'code': code})['ok']
    sv = c.state(code)
    assert sv['game']['spectator'] and sv['controlledSeats'] == [] and sv['game']['legal'] == []
    assert not c.act(code, {'type': 'move', 'uci': 'e2e4'})['ok']         # spectators cannot move
    white = a if a.state(code)['game']['myColor'] == 'w' else b
    assert white.act(code, {'type': 'move', 'uci': 'e2e4'})['ok']
    assert c.wait(lambda: [e for e in c.events('game_event') if e['name'] == 'move_made'])
    assert c.state(code)['game']['moves'] == ['e4']
    # a fourth device joins mid-game and also watches
    d = device('D')
    jd = d.emit('join_room', {'code': code, 'name': 'D'})
    assert jd['ok'] and jd['room']['spectating'] and jd['state']['game']['moves'] == ['e4']
    assert c.emit('leave_room', {'code': code})['ok']
    assert len(a.emit('request_state_sync', {'code': code})['room']['spectators']) == 1


def test_solo_chess_bot_replies(device):
    a = device('Solo')
    ack = a.emit('create_room', {'gameType': 'chess', 'mode': 'solo', 'name': 'Solo', 'settings': {'botLevel': 'easy'}})
    assert ack['ok'] and ack['state']['status'] == 'playing'
    code = ack['room']['code']
    assert a.act(code, {'type': 'move', 'uci': 'e2e4'})['ok']
    assert a.wait(lambda: len(a.state(code)['game']['moves']) == 2, timeout=10)
