"""Room persistence in Redis.

Active rooms are kept in process memory for speed and written to Redis
(debounced, after every change) so a backend restart or redeploy can restore
them. Snapshots are pickled *and* HMAC-signed with SECRET_KEY, so data in
Redis cannot be tampered with to execute code. Keys expire automatically.
"""
import hashlib
import hmac
import logging
import pickle

log = logging.getLogger(__name__)
PREFIX = 'gp:room:'


class NullStore:
    enabled = False

    def save(self, room, ttl):
        pass

    def delete(self, code):
        pass

    def load_all(self):
        return []

    def ping(self):
        return None


class RedisStore:
    enabled = True

    def __init__(self, url, secret):
        import redis
        self.r = redis.Redis.from_url(url, socket_timeout=3, socket_connect_timeout=3)
        self.key = hashlib.sha256(('room-snapshot:' + secret).encode()).digest()

    def _sign(self, blob):
        return hmac.new(self.key, blob, hashlib.sha256).digest()

    def save(self, room, ttl):
        try:
            blob = pickle.dumps(room, protocol=pickle.HIGHEST_PROTOCOL)
            self.r.set(PREFIX + room.code, self._sign(blob) + blob, ex=int(ttl))
        except Exception as e:     # Redis outage must not break live games
            log.warning('room snapshot failed: %s', e)

    def delete(self, code):
        try:
            self.r.delete(PREFIX + code)
        except Exception as e:
            log.warning('room delete failed: %s', e)

    def load_all(self):
        rooms = []
        try:
            for key in self.r.scan_iter(PREFIX + '*', count=200):
                raw = self.r.get(key)
                if not raw or len(raw) < 32:
                    continue
                sig, blob = raw[:32], raw[32:]
                if not hmac.compare_digest(sig, self._sign(blob)):
                    log.warning('ignoring room snapshot with bad signature: %s', key)
                    continue
                try:
                    rooms.append(pickle.loads(blob))
                except Exception as e:
                    log.warning('could not restore %s: %s', key, e)
        except Exception as e:
            log.warning('could not load rooms from redis: %s', e)
        return rooms

    def ping(self):
        try:
            return bool(self.r.ping())
        except Exception:
            return False
