import pickle

from app.games.base import Seat
from app.realtime.rooms import Member, Room
from app.realtime.store import RedisStore


def test_health(app):
    c = app.test_client()
    r = c.get('/api/health').get_json()
    assert r['db'] is True
    assert c.get('/healthz').status_code == 200


def test_register_login_preferences(app):
    c = app.test_client()
    c.post('/api/session')
    r = c.post('/api/auth/register', json={'username': 'player_one', 'password': 'short'})
    assert r.status_code == 400
    r = c.post('/api/auth/register', json={'username': 'player_one', 'password': 'longenough1'})
    data = r.get_json()
    assert r.status_code == 200 and not data['user']['isGuest'] and data['tokenType'] == 'Bearer'
    auth = {'Authorization': f"Bearer {data['accessToken']}"}
    c.put('/api/me/preferences', json={'preferences': {'theme': 'ocean'}}, headers=auth)
    other = app.test_client()                       # another device
    other.post('/api/session')
    assert other.post('/api/auth/login', json={'username': 'player_one', 'password': 'nope'}).status_code == 401
    r = other.post('/api/auth/login', json={'username': 'PLAYER_ONE', 'password': 'longenough1'})
    assert r.status_code == 200
    auth2 = {'Authorization': f"Bearer {r.get_json()['accessToken']}"}
    assert other.get('/api/me/preferences', headers=auth2).get_json()['preferences'] == {'theme': 'ocean'}
    # without the token the device is a guest again (accounts never ride on the cookie)
    assert other.post('/api/session').get_json()['user']['isGuest']


def test_jwt_rejects_tampered_and_expired_tokens(app):
    import jwt as pyjwt
    from datetime import datetime, timedelta, timezone
    c = app.test_client()
    c.post('/api/session')
    tok = c.post('/api/auth/register', json={'username': 'jwt_user', 'password': 'longenough1'}).get_json()['accessToken']
    me = lambda t: c.post('/api/session', headers={'Authorization': f'Bearer {t}'}).get_json()['user']
    assert me(tok)['username'] == 'jwt_user'
    assert me(tok[:-2] + ('AA' if tok[-2:] != 'AA' else 'BB'))['isGuest']
    claims = pyjwt.decode(tok, options={'verify_signature': False})
    expired = pyjwt.encode({**claims, 'exp': datetime.now(timezone.utc) - timedelta(seconds=5)}, app.config['SECRET_KEY'], algorithm='HS256')
    assert me(expired)['isGuest']
    forged = pyjwt.encode(claims, 'not-the-secret', algorithm='HS256')
    assert me(forged)['isGuest']


def test_session_cookie_is_httponly(app):
    c = app.test_client()
    r = c.post('/api/session')
    cookie = r.headers.get('Set-Cookie', '')
    assert 'HttpOnly' in cookie


def test_room_snapshot_signature(monkeypatch):
    class FakeRedis:
        def __init__(self):
            self.d = {}

        def set(self, k, v, ex=None):
            self.d[k] = v

        def get(self, k):
            return self.d.get(k)

        def scan_iter(self, pattern, count=0):
            return list(self.d)

        def delete(self, k):
            self.d.pop(k, None)

    store = RedisStore.__new__(RedisStore)
    store.r = FakeRedis()
    import hashlib
    store.key = hashlib.sha256(b'k').digest()
    room = Room('ABCDEF', 'snakes', 'online', Member('u1', 'A'), {}, bots=1)
    room.start(0)
    store.save(room, 60)
    restored = store.load_all()
    assert restored[0].code == 'ABCDEF' and restored[0].engine.positions == room.engine.positions
    assert restored[0].members['u1'].connected is False
    # tampered snapshot is rejected
    k = list(store.r.d)[0]
    blob = store.r.d[k]
    store.r.d[k] = blob[:32] + pickle.dumps({'evil': True})
    assert store.load_all() == []


def test_restart_recovery_with_real_redis(app):
    """Uses the Redis server when one is reachable (docker compose / CI); skipped otherwise."""
    import pytest
    try:
        store = RedisStore('redis://localhost:6379/15', 'secret')
        if not store.ping():
            pytest.skip('redis not running')
    except Exception:
        pytest.skip('redis not available')
    room = Room('RECOV1', 'ludo', 'online', Member('u9', 'Z'), {}, bots=1)
    room.start(0)
    store.save(room, 60)
    again = [r for r in store.load_all() if r.code == 'RECOV1']
    assert again and again[0].engine.tokens == room.engine.tokens
    store.delete('RECOV1')


def test_rest_rate_limit(app):
    app.config['REST_RATE_LIMIT'] = True
    try:
        c = app.test_client()
        codes = [c.get('/api/rooms/ZZZZZZ', environ_base={'REMOTE_ADDR': '10.9.9.9'}).status_code for _ in range(60)]
        assert 429 in codes
    finally:
        app.config['REST_RATE_LIMIT'] = False


def test_socket_origin_checker_same_origin_and_allowlist():
    from app import _origin_checker
    check = _origin_checker(['http://localhost:5173'])
    env = {'HTTP_HOST': 'games.example.com', 'wsgi.url_scheme': 'http', 'HTTP_X_FORWARDED_PROTO': 'https'}
    assert check('https://games.example.com', env)          # same origin behind a TLS proxy
    assert check('http://localhost:5173', env)               # configured dev frontend
    assert not check('https://evil.example.net', env)        # anything else is refused
    assert check(None, env)                                  # non-browser client
