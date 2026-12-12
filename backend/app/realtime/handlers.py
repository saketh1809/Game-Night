"""Socket.IO event handlers. Every client event returns an acknowledgement
``{ok: bool, ...}``; errors are also emitted as ``game_error``."""
from __future__ import annotations

import logging
import time
from functools import wraps

from flask import current_app, request
from flask_socketio import ConnectionRefusedError, emit, join_room as sio_join

from ..auth import uid_from_socket_token
from ..games.base import GameError
from ..games.registry import CATALOG, engine_for
from .ratelimit import KeyedLimiter
from .rooms import MAX_NAME, REACTIONS, Member, Room, clean_name

log = logging.getLogger(__name__)
_events = KeyedLimiter(rate=12, burst=40)
MAX_ROOMS_PER_USER = 5


def register(socketio, manager):
    def uid():
        return manager.sid_uid.get(request.sid)

    def handler(event):
        """Wrap: auth, flood protection, GameError -> ack + game_error."""
        def deco(fn):
            @socketio.on(event)
            @wraps(fn)
            def wrapper(data=None, *_):
                u = uid()
                if not u:
                    return _fail('Your session expired. Reload the page.', 'auth')
                if not _events.allow(request.sid):
                    return _fail('Too many actions. Slow down.', 'rate_limited')
                data = data if isinstance(data, dict) else {}
                try:
                    return fn(u, data) or {'ok': True}
                except GameError as e:
                    return _fail(str(e))
                except (ValueError, TypeError, KeyError) as e:
                    log.info('bad payload for %s: %s', event, e)
                    return _fail('Invalid request.')
            return wrapper
        return deco

    def _fail(msg, code='invalid'):
        emit('game_error', {'message': msg, 'code': code})
        return {'ok': False, 'error': msg, 'code': code}

    def _room(u, data, required=True) -> Room | None:
        room = manager.get(data.get('code'))
        if room and u in room.members and not room.members[u].left_game:
            return room
        if required:
            raise GameError('You are not in that room.')
        return None

    def _bind(room, m):
        m.sid = request.sid
        was_away = not m.connected and m.disconnected_at is not None
        m.connected = True
        m.disconnected_at = None
        sio_join(room.code)
        room._last_sent.pop(m.uid, None)
        if was_away:
            manager.broadcast(room, 'player_reconnected', {'id': m.pid, 'name': m.name})

    def _full_state(room, u):
        views = room.views()
        return {'room': room.summary(u), 'state': views.get(u)}

    # ------------------------------------------------------------------ connection
    @socketio.on('connect')
    def on_connect(auth=None):
        token = (auth or {}).get('token') if isinstance(auth, dict) else None
        u = uid_from_socket_token(token)
        if not u:
            raise ConnectionRefusedError('unauthorized')
        manager.sid_uid[request.sid] = u
        manager.start_loop()
        # Re-attach this socket to every room the user is in (reconnect / new tab).
        for room in manager.rooms_for(u):
            with room.lock:
                _bind(room, room.members[u])
                manager.send_room(room)
                if room.engine:
                    manager.send_state(room, force_uid=u)
        emit('session', {'rooms': [r.code for r in manager.rooms_for(u)]})

    @socketio.on('disconnect')
    def on_disconnect(*_):
        u = manager.sid_uid.pop(request.sid, None)
        _events.forget(request.sid)
        if not u:
            return
        for room in manager.rooms_for(u):
            with room.lock:
                m = room.members.get(u)
                if m and m.sid == request.sid:
                    m.sid = None
                    m.connected = False
                    m.disconnected_at = time.time()
                    manager.broadcast(room, 'player_disconnected', {'id': m.pid, 'name': m.name})
                    room.dirty = True
                    manager.send_room(room)

    # ------------------------------------------------------------------ rooms
    @handler('create_room')
    def create_room(u, data):
        game_type = data.get('gameType')
        if game_type not in CATALOG:
            raise GameError('Unknown game.')
        mode = data.get('mode') if data.get('mode') in ('solo', 'local', 'online') else 'online'
        if mode not in CATALOG[game_type]['modes']:
            raise GameError('That mode is not available for this game.')
        if len(manager.rooms_for(u)) >= MAX_ROOMS_PER_USER:
            # leave the oldest finished/lobby room to make space
            old = sorted(manager.rooms_for(u), key=lambda r: r.last_active)[0]
            with old.lock:
                manager.remove_member(old, u, time.time())
        cls = engine_for(game_type)
        settings = cls.clean_settings(data.get('settings') or {})
        bots = int(data.get('bots') or 0) if cls.supports_bots else 0
        lo, hi = CATALOG[game_type]['players']
        local = [clean_name(n, f'Player {i + 2}') for i, n in enumerate((data.get('localPlayers') or [])[:hi - 1])] \
            if mode == 'local' else []
        bots = max(0, min(bots, hi - 1 - len(local)))
        if mode == 'solo' and cls.supports_bots:
            bots = max(bots, lo - 1)
        host = Member(u, clean_name(data.get('name'), 'Host'), int(data.get("avatar") or 0) % 17)
        with manager.lock:
            room = Room(manager.new_code(), game_type, mode, host, settings, bots, local)
            manager.rooms[room.code] = room
        with room.lock:
            _bind(room, host)
            if mode in ('solo', 'local') or data.get('autoStart'):
                room.start(time.time())
                manager.broadcast(room, 'game_started', {'code': room.code, 'version': room.version})
            manager.send_room(room)
            manager.send_state(room)
            return {'ok': True, **_full_state(room, u)}

    @handler('join_room')
    def join_room(u, data):
        room = manager.get(data.get('code'))
        if not room:
            raise GameError('No room with that code. Check it and try again.')
        with room.lock:
            m = room.members.get(u)
            if m and not m.left_game:
                _bind(room, m)
                manager.send_room(room)
                return {'ok': True, 'rejoined': True, **_full_state(room, u)}
            if room.mode != 'online':
                raise GameError('That is a private single-device game.')
            full = room.seat_count() >= room.meta['players'][1] and not room.bots
            watch = room.allows_spectators and (data.get('spectate') or room.status == 'playing' or full)
            if not watch and room.status == 'playing':
                raise GameError('This game has already started. Wait for the next one.')
            if not watch and room.seat_count() >= room.meta['players'][1]:
                if room.bots:
                    room.bots -= 1          # a human replaces a computer player
                else:
                    raise GameError('That room is full.')
            if m and m.left_game:
                room.members.pop(u, None)
            taken = {x.name for x in room.members.values()}
            name = clean_name(data.get('name'), 'Player')
            base, n = name, 2
            while name in taken:
                name = f'{base[:MAX_NAME - 3]} {n}'
                n += 1
            m = Member(u, name, int(data.get("avatar") or 0) % 17)
            m.spectator = bool(watch)
            room.members[u] = m
            if room.status == 'finished' and not watch:
                room.status = 'lobby'
            _bind(room, m)
            manager.broadcast(room, 'spectator_joined' if watch else 'player_joined', {'id': m.pid, 'name': m.name})
            if watch and room.engine:
                manager.send_state(room, force_uid=u)
            room.dirty = True
            manager.send_room(room)
            return {'ok': True, **_full_state(room, u)}

    @handler('leave_room')
    def leave_room(u, data):
        room = _room(u, data, required=False)
        if room:
            with room.lock:
                manager.remove_member(room, u, time.time())
        return {'ok': True}

    @handler('take_seat')
    def take_seat(u, data):
        room = _room(u, data)
        with room.lock:
            m = room.members[u]
            if not getattr(m, 'spectator', False):
                return {'ok': True}
            if room.status == 'playing':
                raise GameError('Wait until this game ends.')
            if room.seat_count() >= room.meta['players'][1]:
                raise GameError('Both seats are taken.')
            m.spectator = False
            m.ready = False
            if room.status == 'finished':
                room.status = 'lobby'
                room.engine = None
            manager.broadcast(room, 'player_joined', {'id': m.pid, 'name': m.name})
            room.dirty = True
            manager.send_room(room)

    @handler('player_ready')
    def player_ready(u, data):
        room = _room(u, data)
        with room.lock:
            m = room.members[u]
            m.ready = bool(data.get('ready', True))
            manager.broadcast(room, 'player_ready', {'id': m.pid, 'ready': m.ready})
            room.dirty = True
            manager.send_room(room)

    @handler('update_settings')
    def update_settings(u, data):
        room = _room(u, data)
        with room.lock:
            if u != room.host_uid:
                raise GameError('Only the host can change settings.')
            if room.status == 'playing':
                raise GameError('Settings are locked while a game is running.')
            cls = engine_for(room.game_type)
            if isinstance(data.get('settings'), dict):
                room.settings = cls.clean_settings({**room.settings, **data['settings']})
            if 'bots' in data and cls.supports_bots:
                hi = room.meta['players'][1]
                room.bots = max(0, min(int(data['bots']), hi - len(room.humans()) - len(room.local_players)))
            for m in room.members.values():
                m.ready = False if m.uid != room.host_uid else m.ready
            room.dirty = True
            manager.send_room(room)

    @handler('set_team')
    def set_team(u, data):
        room = _room(u, data)
        with room.lock:
            if room.status == 'playing':
                raise GameError('Teams are locked during the game.')
            team = data.get('team')
            room.members[u].team = team if team in (0, 1) else None
            room.dirty = True
            manager.send_room(room)

    @handler('start_game')
    def start_game(u, data):
        room = _room(u, data)
        with room.lock:
            if u != room.host_uid:
                raise GameError('Only the host can start the game.')
            room.members = {k: v for k, v in room.members.items() if not v.left_game}
            room.start(time.time())
            manager.broadcast(room, 'game_started', {'code': room.code, 'version': room.version})
            manager.send_room(room)
            manager.send_state(room)

    @handler('rematch_requested')
    def rematch(u, data):
        room = _room(u, data)
        with room.lock:
            if room.status != 'finished':
                raise GameError('The game is still running.')
            m = room.members[u]
            m.rematch = True
            humans = [x for x in room.humans() if x.connected]
            agreed = [x for x in humans if x.rematch]
            manager.broadcast(room, 'rematch_requested', {'id': m.pid, 'name': m.name,
                                                          'count': len(agreed), 'needed': len(humans)})
            if len(agreed) == len(humans) or room.mode != 'online' or u == room.host_uid and data.get('force'):
                room.members = {k: v for k, v in room.members.items() if not v.left_game}
                for x in room.members.values():
                    x.ready = True
                room.start(time.time())
                manager.broadcast(room, 'game_started', {'code': room.code, 'version': room.version, 'rematch': True})
                manager.send_state(room)
            manager.send_room(room)

    @handler('return_to_lobby')
    def return_to_lobby(u, data):
        room = _room(u, data)
        with room.lock:
            if u != room.host_uid:
                raise GameError('Only the host can do that.')
            if room.status == 'playing':
                raise GameError('Finish or leave the game first.')
            room.status = 'lobby'
            room.engine = None
            room.members = {k: v for k, v in room.members.items() if not v.left_game}
            room.version += 1
            room.dirty = True
            manager.send_room(room)

    # ------------------------------------------------------------------ gameplay
    @handler('game_action')
    def game_action(u, data):
        room = _room(u, data)
        with room.lock:
            m = room.members[u]
            action_id = str(data.get('actionId') or '')[:64]
            if action_id and action_id in m.recent_actions:
                return {**m.recent_actions[action_id], 'duplicate': True}
            e = room.engine
            if not e or room.status not in ('playing', 'finished'):
                raise GameError('The game has not started yet.')
            action = data.get('action')
            if not isinstance(action, dict) or not isinstance(action.get('type'), str):
                raise GameError('Invalid action.')
            if action['type'] in getattr(e, 'host_actions', ()) and u != room.host_uid:
                raise GameError('Only the host can do that.')
            seat = data.get('seatId')
            if seat is None:
                turn = set(e.current_turn())
                seat = next((s for s in m.seats if s in turn), m.seats[0] if m.seats else None)
            if seat not in m.seats:
                raise GameError('You cannot act for that player.')
            if room.status == 'finished' and action['type'] not in getattr(e, 'host_actions', ()):
                raise GameError('The game is over.')
            expected = data.get('expectedVersion')
            if isinstance(expected, int) and action.get('strict') and expected != room.version:
                raise GameError('Your board was out of date; it has been refreshed.')
            events = e.apply(seat, action, time.time())
            if events:
                manager.dispatch(room, events)
            else:
                room.version += 1
                room.dirty = True
                manager.send_state(room)
            ack = {'ok': True, 'version': room.version}
            if action_id:
                m.recent_actions[action_id] = ack
                while len(m.recent_actions) > 64:
                    m.recent_actions.popitem(last=False)
            return ack

    @handler('request_state_sync')
    def request_state_sync(u, data):
        room = _room(u, data)
        with room.lock:
            m = room.members[u]
            if m.sid != request.sid:
                _bind(room, m)
            room._last_sent.pop(u, None)
            return {'ok': True, **_full_state(room, u)}

    @handler('player_reaction')
    def player_reaction(u, data):
        room = _room(u, data)
        reaction = data.get('reaction')
        if reaction not in REACTIONS:
            raise GameError('Unknown reaction.')
        with room.lock:
            m = room.members[u]
            now = time.time()
            m.reaction_times = [t for t in m.reaction_times if now - t < 10]
            if now - m.last_reaction < 1.5 or len(m.reaction_times) >= 5:
                raise GameError('Easy on the reactions!')
            m.last_reaction = now
            m.reaction_times.append(now)
            manager.broadcast(room, 'player_reaction', {'id': m.pid, 'seats': m.seats, 'name': m.name,
                                                        'reaction': reaction, 'at': int(now * 1000)})
