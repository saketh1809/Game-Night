import os
import sys
import time
import uuid

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import create_app  # noqa: E402
from app.extensions import db, socketio  # noqa: E402


@pytest.fixture(scope='session')
def app():
    app = create_app('testing')
    with app.app_context():
        db.drop_all()          # fresh schema per run (matters on a reused Postgres test DB)
        db.create_all()
    yield app


class Device:
    """One browser/PWA: its own cookie jar (guest identity) and socket."""

    def __init__(self, app, name):
        self.app = app
        self.http = app.test_client()
        r = self.http.post('/api/session')
        assert r.status_code == 200
        self.user = r.get_json()['user']
        self.token = r.get_json()['socketToken']
        self.name = name
        self.connect()

    def connect(self):
        self.sock = socketio.test_client(self.app, flask_test_client=self.http, auth={'token': self.token})
        assert self.sock.is_connected()
        self.inbox = []

    def emit(self, event, data=None):
        return self.sock.emit(event, data or {}, callback=True)

    def pump(self):
        self.inbox += self.sock.get_received()
        return self.inbox

    def events(self, name):
        return [e['args'][0] for e in self.pump() if e['name'] == name]

    def last(self, name):
        ev = self.events(name)
        return ev[-1] if ev else None

    def state(self, code):
        ack = self.emit('request_state_sync', {'code': code})
        assert ack['ok'], ack
        return ack['state']

    def act(self, code, action, seat=None, action_id=None):
        data = {'code': code, 'action': action, 'actionId': action_id or uuid.uuid4().hex}
        if seat:
            data['seatId'] = seat
        return self.emit('game_action', data)

    def wait(self, fn, timeout=8):
        end = time.time() + timeout
        while time.time() < end:
            self.pump()
            v = fn()
            if v:
                return v
            time.sleep(0.05)
        return None

    def close(self):
        if self.sock.is_connected():
            self.sock.disconnect()


@pytest.fixture
def device(app):
    made = []

    def make(name='P'):
        d = Device(app, name)
        made.append(d)
        return d
    yield make
    for d in made:
        d.close()
