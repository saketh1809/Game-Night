"""Centralised multiplayer rooms, shared by every game.

A Room owns members (humans identified by their user id), lobby settings and,
once started, a GameEngine. All mutation happens under ``room.lock``. The
RoomManager runs one background loop that ticks engines (bots, timers),
handles disconnect timeouts / host migration / expiry, and snapshots dirty
rooms to Redis.
"""
from __future__ import annotations

import json
import logging
import secrets
import threading
import time
from collections import OrderedDict

from ..games.base import Event, GameError, Seat
from ..games.registry import CATALOG, engine_for

log = logging.getLogger(__name__)
CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'   # no 0/O/1/I/L
CODE_LEN = 6
REACTIONS = ('thumbs_up', 'laugh', 'clap', 'fire', 'heart', 'wow', 'gg', 'well_played', 'nice_move')
BOT_NAMES = ['Aarav', 'Mira', 'Kabir', 'Zoya', 'Rohan', 'Isha', 'Dev', 'Tara']
MAX_NAME = 20


def clean_name(name, fallback='Player'):
    name = ' '.join(str(name or '').split())[:MAX_NAME]
    return ''.join(ch for ch in name if ch.isprintable()) or fallback


class Member:
    def __init__(self, uid, name, avatar=0):
        self.uid = uid                               # private: never sent to others
        self.pid = 'm' + secrets.token_hex(5)        # public id
        self.name = name
        self.avatar = avatar
        self.sid: str | None = None
        self.connected = False
        self.disconnected_at: float | None = None
        self.ready = False
        self.team: int | None = None
        self.seats: list[str] = []
        self.recent_actions: OrderedDict = OrderedDict()   # actionId -> ack (dedupe)
        self.last_reaction = 0.0
        self.reaction_times: list[float] = []
        self.rematch = False
        self.left_game = False
        self.spectator = False          # watching only: no seat, never counted as a player

    def public(self, host_uid):
        return {'id': self.pid, 'name': self.name, 'avatar': self.avatar, 'connected': self.connected,
                'ready': self.ready, 'isHost': self.uid == host_uid, 'team': self.team,
                'seats': self.seats, 'rematch': self.rematch}


class Room:
    def __init__(self, code, game_type, mode, host: Member, settings, bots=0, local_players=None):
        self.code = code
        self.game_type = game_type
        self.mode = mode                           # solo | local | online
        self.members: dict[str, Member] = {host.uid: host}
        self.host_uid = host.uid
        self.settings = settings
        self.bots = bots
        self.local_players = local_players or []   # extra names controlled by the host (local mode)
        self.engine = None
        self.status = 'lobby'                      # lobby | playing | finished
        self.version = 0
        self.created = time.time()
        self.last_active = time.time()
        self.started_at: float | None = None
        self.results = None
        self.recorded = False
        self.closed = False
        self.dirty = True
        self.lock = threading.RLock()
        self._last_sent: dict[str, str] = {}

    # pickling for the Redis snapshot (locks and caches are not picklable/needed)
    def __getstate__(self):
        d = dict(self.__dict__)
        d.pop('lock', None)
        d['_last_sent'] = {}
        return d

    def __setstate__(self, d):
        self.__dict__.update(d)
        self.lock = threading.RLock()
        for m in self.members.values():
            m.sid = None
            if m.connected:
                m.connected = False
                m.disconnected_at = time.time()

    # ------------------------------------------------------------------ info
    @property
    def meta(self):
        return CATALOG[self.game_type]

    def host(self):
        return self.members.get(self.host_uid)

    def humans(self):
        return [m for m in self.members.values() if not m.left_game and not getattr(m, 'spectator', False)]

    def spectators(self):
        return [m for m in self.members.values() if not m.left_game and getattr(m, 'spectator', False)]

    @property
    def allows_spectators(self):
        return bool(self.meta.get('spectators')) and self.mode == 'online'

    def seat_count(self):
        return len(self.humans()) + len(self.local_players) + self.bots

    def member_by_seat(self, seat_id):
        for m in self.members.values():
            if seat_id in m.seats:
                return m
        return None

    def summary(self, for_uid=None):
        host = self.host()
        return {
            'code': self.code, 'gameType': self.game_type, 'mode': self.mode, 'status': self.status,
            'hostId': host.pid if host else None,
            'members': [m.public(self.host_uid) for m in self.humans()],
            'spectators': [{'id': m.pid, 'name': m.name, 'avatar': m.avatar, 'connected': m.connected}
                           for m in self.spectators()],
            'allowsSpectators': self.allows_spectators,
            'spectating': bool(for_uid in self.members and getattr(self.members[for_uid], 'spectator', False)),
            'settings': self.settings, 'bots': self.bots, 'localPlayers': self.local_players,
            'minPlayers': self.meta['players'][0], 'maxPlayers': self.meta['players'][1],
            'version': self.version, 'leavePolicy': self.meta['leave'],
            'you': self.members[for_uid].pid if for_uid in self.members else None,
            'canStart': self.can_start()[0],
            'startBlocker': self.can_start()[1],
        }

    def can_start(self):
        lo, hi = self.meta['players']
        n = self.seat_count()
        if n < lo:
            return False, f'Need at least {lo} players.'
        if n > hi:
            return False, f'At most {hi} players.'
        if self.status == 'playing':
            return False, 'The game is already running.'
        if self.mode == 'online':
            not_ready = [m.name for m in self.humans() if m.uid != self.host_uid and not m.ready and m.connected]
            if not_ready:
                return False, 'Waiting for ' + ', '.join(not_ready) + ' to be ready.'
        if self.game_type == 'taboo':
            teams = [m.team for m in self.humans()]
            unassigned = teams.count(None)
            t0, t1 = teams.count(0), teams.count(1)
            if min(t0 + unassigned, t1 + unassigned) == 0 or (t0 + t1 + unassigned) < 2:
                return False, 'Each team needs at least one player.'
        return True, None

    # ------------------------------------------------------------------ lifecycle
    def start(self, now):
        ok, why = self.can_start()
        if not ok:
            raise GameError(why)
        seats: list[Seat] = []
        avatar = 0
        for m in self.humans():
            sid = 's' + secrets.token_hex(4)
            m.seats = [sid]
            seats.append(Seat(sid, m.name, avatar=m.avatar, team=m.team))
        host = self.host()
        for name in self.local_players:
            sid = 's' + secrets.token_hex(4)
            host.seats.append(sid)
            seats.append(Seat(sid, name, avatar=(len(seats) * 3) % 12))
        engine_cls = engine_for(self.game_type)
        if self.bots and not engine_cls.supports_bots:
            raise GameError('This game has no computer players.')
        used = {s.name for s in seats}
        names = [n for n in BOT_NAMES if n not in used]
        for i in range(self.bots):
            seats.append(Seat('b' + secrets.token_hex(4), f'{names[i % len(names)]} (CPU)', is_bot=True,
                              avatar=(i * 5 + 2) % 12))
        self.engine = engine_cls(seats, self.settings)
        self.settings = self.engine.settings
        self.status = 'playing'
        self.started_at = now
        self.results = None
        self.recorded = False
        for m in self.members.values():
            m.ready = False
            m.rematch = False
        self.version += 1
        self.dirty = True

    def views(self):
        """Per-member view (JSON-serialisable) of the engine state."""
        out = {}
        e = self.engine
        turn = set(e.current_turn()) if e else set()
        for m in self.members.values():
            if not e:
                continue
            seat = next((s for s in m.seats if s in turn), m.seats[0] if m.seats else None)
            out[m.uid] = {'code': self.code, 'gameType': self.game_type, 'version': self.version, 'status': self.status,
                          'seatId': seat, 'controlledSeats': m.seats, 'turn': sorted(turn),
                          'results': self.results, 'serverNow': int(time.time() * 1000),
                          'game': e.view_for(seat)}
        return out


class RoomManager:
    def __init__(self, socketio, store, config, recorder=None):
        self.sio = socketio
        self.store = store
        self.cfg = config
        self.recorder = recorder
        self.rooms: dict[str, Room] = {}
        self.sid_uid: dict[str, str] = {}
        self.lock = threading.Lock()
        self._loop_started = False
        self._last_save = 0.0

    # ------------------------------------------------------------------ registry
    def new_code(self):
        for _ in range(100):
            code = ''.join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LEN))
            if code not in self.rooms:
                return code
        raise GameError('Could not allocate a room code, try again.')

    def get(self, code):
        return self.rooms.get(str(code or '').strip().upper())

    def rooms_for(self, uid):
        return [r for r in list(self.rooms.values()) if uid in r.members and not r.members[uid].left_game]

    def restore(self):
        for room in self.store.load_all():
            if room.code not in self.rooms:
                self.rooms[room.code] = room
        if self.rooms:
            log.info('restored %d rooms from redis', len(self.rooms))

    def delete(self, room, reason='closed'):
        room.closed = True
        with self.lock:
            self.rooms.pop(room.code, None)
        self.store.delete(room.code)
        self.sio.emit('room_closed', {'code': room.code, 'reason': reason}, to=room.code)

    # ------------------------------------------------------------------ emitting
    def emit_member(self, m, event, data):
        if m.sid:
            self.sio.emit(event, data, to=m.sid)

    def broadcast(self, room, event, data):
        # tag every room broadcast with its code so a client seated in several rooms can tell them apart
        if isinstance(data, dict) and 'code' not in data:
            data = {**data, 'code': room.code}
        self.sio.emit(event, data, to=room.code)

    def send_room(self, room):
        for m in room.members.values():
            if m.sid:
                self.emit_member(m, 'room_updated', room.summary(m.uid))

    def send_state(self, room, force_uid=None):
        """Send each member its own view, skipping members whose view is unchanged."""
        if not room.engine:
            return
        for uid, view in room.views().items():
            m = room.members[uid]
            if not m.sid:
                continue
            body = dict(view)
            body.pop('serverNow', None)
            key = json.dumps(body, sort_keys=True, default=str)
            if uid != force_uid and room._last_sent.get(uid) == key:
                continue
            room._last_sent[uid] = key
            self.emit_member(m, 'game_state_updated', view)

    def dispatch(self, room, events: list[Event]):
        """Deliver engine events, respecting their audience, then sync state."""
        room.version += 1
        room.dirty = True
        room.last_active = time.time()
        for ev in events:
            if ev.name == 'noop':
                continue
            payload = {'code': room.code, 'name': ev.name, 'payload': ev.payload, 'version': room.version}
            for m in room.members.values():
                if not m.sid:
                    continue
                if ev.to is not None and ev.to not in m.seats:
                    continue
                if ev.exclude is not None and ev.exclude in m.seats:
                    continue
                self.emit_member(m, 'game_event', payload)
                if ev.name == 'turn_changed':
                    self.emit_member(m, 'turn_changed', ev.payload)
        self._check_finished(room)
        self.send_state(room)

    def _check_finished(self, room):
        e = room.engine
        if not e:
            return
        if e.finished and room.status == 'playing':
            room.status = 'finished'
            room.results = e.results()
            self.broadcast(room, 'game_completed', {'code': room.code, 'results': room.results, 'version': room.version})
            if self.recorder and not room.recorded:
                room.recorded = True
                try:
                    self.recorder(room)
                except Exception:
                    log.exception('could not record match')
            self.send_room(room)
        elif not e.finished and room.status == 'finished':
            # Rummy "next round" re-opens the same game.
            room.status = 'playing'
            room.results = None
            room.recorded = False
            self.send_room(room)

    # ------------------------------------------------------------------ background loop
    def start_loop(self):
        if self._loop_started:
            return
        self._loop_started = True
        self.sio.start_background_task(self._loop)

    def _loop(self):
        while True:
            self.sio.sleep(0.1)
            try:
                self.tick(time.time())
            except Exception:
                log.exception('room loop error')

    def tick(self, now):
        for room in list(self.rooms.values()):
            with room.lock:
                if room.closed:
                    continue
                if room.status == 'playing' and room.engine:
                    try:
                        events = room.engine.tick(now)
                    except GameError:
                        events = []
                    except Exception:
                        log.exception('engine tick failed in %s', room.code)
                        events = []
                    if events:
                        self.dispatch(room, events)
                self._presence(room, now)
                if room.closed:
                    continue
                connected = any(m.connected for m in room.members.values())
                if connected:
                    room.last_active = max(room.last_active, now - 1)
                idle = now - room.last_active
                ttl = self.cfg['ROOM_FINISHED_TTL'] if room.status == 'finished' else self.cfg['ROOM_IDLE_TTL']
                if not connected and idle > min(ttl, self.cfg['ROOM_IDLE_TTL']):
                    self.delete(room, 'expired')
        if now - self._last_save > 1.0:
            self._last_save = now
            for room in list(self.rooms.values()):
                if room.dirty and not room.closed:
                    with room.lock:
                        room.dirty = False
                        self.store.save(room, self.cfg['ROOM_IDLE_TTL'] + 600)

    def _presence(self, room, now):
        changed = False
        for uid, m in list(room.members.items()):
            if m.connected or not m.disconnected_at or m.left_game:
                continue
            gone = now - m.disconnected_at
            if room.status != 'playing' and gone > self.cfg['LOBBY_DISCONNECT_TTL']:
                self.remove_member(room, uid, now, notify=False)
                changed = True
            elif room.status == 'playing' and gone > self.cfg['INGAME_DISCONNECT_TTL']:
                self.remove_member(room, uid, now, notify=False)
                changed = True
        host = room.host()
        if host and not host.connected and host.disconnected_at and \
                now - host.disconnected_at > self.cfg['HOST_DISCONNECT_GRACE']:
            nxt = next((m for m in room.humans() if m.connected), None)
            if nxt:
                room.host_uid = nxt.uid
                self.broadcast(room, 'host_changed', {'hostId': nxt.pid, 'reason': 'host_disconnected'})
                changed = True
        if room.closed:
            return
        if changed:
            room.dirty = True
            self.send_room(room)

    # ------------------------------------------------------------------ membership
    def remove_member(self, room, uid, now, notify=True):
        m = room.members.get(uid)
        if not m:
            return
        if getattr(m, 'spectator', False):
            room.members.pop(uid, None)
            if m.sid:
                try:
                    self.sio.server.leave_room(m.sid, room.code, namespace='/')
                except Exception:
                    pass
            self.broadcast(room, 'spectator_left', {'id': m.pid, 'name': m.name})
            room.dirty = True
            if notify:
                self.send_room(room)
            return
        if room.engine and room.status == 'playing':
            # Keep the member record (their seats stay in the engine) but apply the leave policy.
            events = []
            for seat in m.seats:
                events += room.engine.on_seat_left(seat, now)
            m.left_game = True
            m.connected = False
            if m.sid:
                try:
                    self.sio.server.leave_room(m.sid, room.code, namespace='/')
                except Exception:
                    pass
            m.sid = None
            self.dispatch(room, events or [Event('noop', {})])
        else:
            room.members.pop(uid, None)
            if m.sid:
                try:
                    self.sio.server.leave_room(m.sid, room.code, namespace='/')
                except Exception:
                    pass
        if room.mode == 'local' and uid == room.host_uid:
            room.local_players = []
        self.broadcast(room, 'player_left', {'id': m.pid, 'name': m.name})
        if room.host_uid == uid:
            nxt = next((x for x in room.humans() if x.connected), None) or next(iter(room.humans()), None)
            room.host_uid = nxt.uid if nxt else None
            if nxt:
                self.broadcast(room, 'host_changed', {'hostId': nxt.pid, 'reason': 'host_left'})
        if not room.humans():
            self.delete(room, 'empty')
            return
        room.dirty = True
        if notify:
            self.send_room(room)
