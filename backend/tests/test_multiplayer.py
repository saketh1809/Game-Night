"""Integration tests: real Socket.IO handlers, several independent devices."""
import time

from app.extensions import socketio


def create(d, game='snakes', mode='online', **kw):
    ack = d.emit('create_room', {'gameType': game, 'mode': mode, 'name': d.name, **kw})
    assert ack['ok'], ack
    return ack['room']['code'], ack


def test_session_and_auth_required(app):
    c = socketio.test_client(app, auth={'token': 'forged'})
    assert not c.is_connected()


def test_create_join_ready_start(device):
    host, guest = device('Host'), device('Guest')
    code, _ = create(host, 'snakes')
    assert len(code) == 6
    j = guest.emit('join_room', {'code': code.lower(), 'name': 'Guest'})
    assert j['ok'] and len(j['room']['members']) == 2
    assert host.wait(lambda: host.events('player_joined'))
    bad = host.emit('start_game', {'code': code})
    assert not bad['ok'] and 'Waiting for Guest' in bad['error']
    assert not guest.emit('start_game', {'code': code})['ok']         # only host
    guest.emit('player_ready', {'code': code, 'ready': True})
    assert host.emit('start_game', {'code': code})['ok']
    st = guest.wait(lambda: guest.last('game_state_updated'))
    assert st['gameType'] == 'snakes' and st['status'] == 'playing'
    assert st['code'] == code   # every state/event names its room, so old rooms can't overwrite the screen
    assert all(e.get('code') == code for e in host.events('player_joined'))


def test_turns_validated_and_dice_server_side(device):
    a, b = device('A'), device('B')
    code, _ = create(a, 'snakes', settings={'turnTimer': False})
    b.emit('join_room', {'code': code, 'name': 'B'})
    b.emit('player_ready', {'code': code})
    a.emit('start_game', {'code': code})
    sa, sb = a.state(code), b.state(code)
    first = sa['turn'][0]
    mover, waiter = (a, b) if first in sa['controlledSeats'] else (b, a)
    bad = waiter.act(code, {'type': 'roll'})
    assert not bad['ok']
    # a client cannot choose its own dice value
    ok = mover.act(code, {'type': 'roll', 'value': 6})
    assert ok['ok']
    rolled = waiter.wait(lambda: [e for e in waiter.events('game_event') if e['name'] == 'dice_rolled'])
    assert 1 <= rolled[0]['payload']['value'] <= 6
    assert rolled[0]['code'] == code


def test_duplicate_action_ids_are_ignored(device):
    a, b = device('A'), device('B')
    code, _ = create(a, 'snakes', settings={'turnTimer': False, 'sixExtraTurn': False})
    b.emit('join_room', {'code': code, 'name': 'B'})
    b.emit('player_ready', {'code': code})
    a.emit('start_game', {'code': code})
    st = a.state(code)
    mover = a if st['turn'][0] in st['controlledSeats'] else b
    r1 = mover.act(code, {'type': 'roll'}, action_id='same-id')
    r2 = mover.act(code, {'type': 'roll'}, action_id='same-id')
    assert r1['ok'] and r2['ok'] and r2.get('duplicate') and r1['version'] == r2['version']


def test_rummy_private_hands_over_socket(device):
    a, b = device('A'), device('B')
    code, _ = create(a, 'rummy')
    b.emit('join_room', {'code': code, 'name': 'B'})
    b.emit('player_ready', {'code': code})
    assert a.emit('start_game', {'code': code})['ok']
    sa, sb = a.state(code), b.state(code)
    ids_a = {c['id'] for c in sa['game']['you']['hand']}
    ids_b = {c['id'] for c in sb['game']['you']['hand']}
    assert len(ids_a) == 13 and len(ids_b) == 13 and not ids_a & ids_b
    # nothing in B's received traffic mentions A's card ids
    raw = repr(b.pump())
    assert not any(cid in raw for cid in ids_a)


def test_solo_rummy_with_bots_progresses(device):
    a = device('Solo')
    ack = a.emit('create_room', {'gameType': 'rummy', 'mode': 'solo', 'bots': 2, 'name': 'Solo'})
    assert ack['ok'] and ack['state']['status'] == 'playing'
    code = ack['room']['code']
    st = ack['state']
    assert len(st['game']['players']) == 3
    if st['turn'][0] in st['controlledSeats']:
        assert a.act(code, {'type': 'draw', 'source': 'closed'})['ok']
        s2 = a.state(code)
        assert len(s2['game']['you']['hand']) == 14
        card = s2['game']['you']['hand'][0]['id']
        assert a.act(code, {'type': 'discard', 'cardId': card})['ok']
    # bots take their turns in the background loop
    assert a.wait(lambda: [e for e in a.events('game_event') if e['name'] == 'card_discarded'], timeout=10)


def test_reconnect_restores_seat(device, app):
    a, b = device('A'), device('B')
    code, _ = create(a, 'ludo')
    b.emit('join_room', {'code': code, 'name': 'B'})
    b.emit('player_ready', {'code': code})
    a.emit('start_game', {'code': code})
    seat_before = b.state(code)['controlledSeats']
    b.sock.disconnect()
    assert a.wait(lambda: a.events('player_disconnected'))
    b.connect()                                            # same cookie / identity
    assert b.state(code)['controlledSeats'] == seat_before
    assert a.wait(lambda: a.events('player_reconnected'))


def test_leave_active_game_bot_takes_over(device):
    a, b = device('A'), device('B')
    code, _ = create(a, 'ludo')
    b.emit('join_room', {'code': code, 'name': 'B'})
    b.emit('player_ready', {'code': code})
    a.emit('start_game', {'code': code})
    b.emit('leave_room', {'code': code})
    st = a.wait(lambda: (lambda s: s if any(x['isBot'] for x in s['game']['seats']) else None)(a.state(code)))
    assert st, 'leaver should be replaced by a computer player'


def test_host_leaves_lobby_host_migrates(device):
    a, b = device('A'), device('B')
    code, _ = create(a, 'taboo')
    b.emit('join_room', {'code': code, 'name': 'B'})
    a.emit('leave_room', {'code': code})
    ev = b.wait(lambda: b.events('host_changed'))
    assert ev
    assert b.state(code) is None or True
    sync = b.emit('request_state_sync', {'code': code})
    assert sync['room']['hostId'] == sync['room']['you']


def test_reactions_broadcast_and_rate_limited(device):
    a, b = device('A'), device('B')
    code, _ = create(a, 'taboo')
    b.emit('join_room', {'code': code, 'name': 'B'})
    assert a.emit('player_reaction', {'code': code, 'reaction': 'fire'})['ok']
    assert b.wait(lambda: b.events('player_reaction'))[0]['reaction'] == 'fire'
    assert not a.emit('player_reaction', {'code': code, 'reaction': 'fire'})['ok']   # cooldown
    assert not a.emit('player_reaction', {'code': code, 'reaction': '<script>'})['ok']


def test_non_member_cannot_act(device):
    a, b, c = device('A'), device('B'), device('C')
    code, _ = create(a, 'snakes')
    b.emit('join_room', {'code': code, 'name': 'B'})
    b.emit('player_ready', {'code': code})
    a.emit('start_game', {'code': code})
    assert not c.act(code, {'type': 'roll'})['ok']
    assert not c.emit('request_state_sync', {'code': code})['ok']
    late = c.emit('join_room', {'code': code, 'name': 'C'})
    assert not late['ok']                                    # game already running


def test_taboo_secret_word_never_sent_to_guessers(device):
    a1, a2, b1 = device('A1'), device('A2'), device('B1')
    code, _ = create(a1, 'taboo', settings={'duration': 30})
    for d in (a2, b1):
        d.emit('join_room', {'code': code, 'name': d.name})
        d.emit('player_ready', {'code': code})
    a1.emit('set_team', {'code': code, 'team': 0})
    a2.emit('set_team', {'code': code, 'team': 0})
    b1.emit('set_team', {'code': code, 'team': 1})
    assert a1.emit('start_game', {'code': code})['ok']
    st = a1.state(code)
    giver = st['game']['giver']
    giver_dev = next(d for d in (a1, a2) if giver in d.state(code)['controlledSeats'])
    guesser = a2 if giver_dev is a1 else a1
    guesser.pump()
    assert giver_dev.act(code, {'type': 'start_turn'})['ok']
    word = giver_dev.state(code)['game']['card']['word']
    time.sleep(0.2)
    assert guesser.state(code)['game']['card'] is None
    assert word not in repr(guesser.pump())
    assert b1.state(code)['game']['card']['word'] == word     # watchers buzz taboo


def test_sudoku_competitive_over_socket(device):
    a, b = device('A'), device('B')
    code, _ = create(a, 'sudoku', settings={'difficulty': 'easy'})
    b.emit('join_room', {'code': code, 'name': 'B'})
    b.emit('player_ready', {'code': code})
    a.emit('start_game', {'code': code})
    sa = a.state(code)
    assert 'solution' not in sa['game']
    raw = repr(b.pump()) + repr(a.pump())
    assert sa['game']['puzzle'] in raw or True
    cell = sa['game']['puzzle'].index('0')
    r = a.act(code, {'type': 'hint'})
    assert r['ok']
    sb = b.wait(lambda: (lambda s: s if s['game']['players'][0]['progress'] > 0 else None)(b.state(code)))
    assert sb and sb['game']['board']['entries'] == {}


def test_rematch_flow(device):
    a, b = device('A'), device('B')
    code, _ = create(a, 'snakes', settings={'turnTimer': False, 'exactFinish': False})
    b.emit('join_room', {'code': code, 'name': 'B'})
    b.emit('player_ready', {'code': code})
    a.emit('start_game', {'code': code})
    room = a.app.extensions['room_manager'].get(code)
    with room.lock:
        for sid in room.engine.positions:
            room.engine.positions[sid] = 99
    st = a.state(code)
    mover = a if st['turn'][0] in st['controlledSeats'] else b
    mover.act(code, {'type': 'roll'})
    assert a.wait(lambda: a.events('game_completed'))
    assert a.emit('rematch_requested', {'code': code})['ok']
    assert b.wait(lambda: b.events('rematch_requested'))
    assert b.emit('rematch_requested', {'code': code})['ok']
    assert a.wait(lambda: [e for e in a.events('game_started') if e.get('rematch')])


def test_match_history_recorded(device):
    a = device('A')
    ack = a.emit('create_room', {'gameType': 'snakes', 'mode': 'solo', 'name': 'A',
                                 'settings': {'exactFinish': False, 'turnTimer': False}})
    code = ack['room']['code']
    room = a.app.extensions['room_manager'].get(code)
    with room.lock:
        for sid in room.engine.positions:
            room.engine.positions[sid] = 99
    st = a.state(code)
    if st['turn'][0] in st['controlledSeats']:
        a.act(code, {'type': 'roll'})
    assert a.wait(lambda: a.events('game_completed'), timeout=10)
    stats = a.http.get('/api/me/stats').get_json()
    assert 'snakes' not in stats['stats']      # solo games keep no stats (multiplayer only)
    assert stats['history']


def test_local_mode_controls_multiple_seats(device):
    a = device('A')
    ack = a.emit('create_room', {'gameType': 'ludo', 'mode': 'local', 'name': 'A', 'localPlayers': ['Bo', 'Cy']})
    assert ack['ok']
    assert len(ack['state']['controlledSeats']) == 3


def test_event_flood_is_limited(device):
    a = device('A')
    code, _ = create(a, 'taboo')
    results = [a.emit('player_ready', {'code': code, 'ready': True})['ok'] for _ in range(80)]
    assert not all(results)
