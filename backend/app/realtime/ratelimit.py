"""Small token-bucket limiter used for Socket.IO events and REST endpoints.
Process-local: the platform runs a single backend process (see README)."""
import threading
import time
from functools import wraps

from flask import current_app, jsonify, request


class TokenBucket:
    __slots__ = ('rate', 'burst', 'tokens', 'stamp')

    def __init__(self, rate, burst):
        self.rate, self.burst = rate, burst
        self.tokens = burst
        self.stamp = time.monotonic()

    def take(self, cost=1.0):
        now = time.monotonic()
        self.tokens = min(self.burst, self.tokens + (now - self.stamp) * self.rate)
        self.stamp = now
        if self.tokens >= cost:
            self.tokens -= cost
            return True
        return False


class KeyedLimiter:
    def __init__(self, rate, burst, max_keys=50000):
        self.rate, self.burst, self.max_keys = rate, burst, max_keys
        self.buckets = {}
        self.lock = threading.Lock()

    def allow(self, key, cost=1.0):
        with self.lock:
            b = self.buckets.get(key)
            if b is None:
                if len(self.buckets) >= self.max_keys:
                    self.buckets.clear()
                b = self.buckets[key] = TokenBucket(self.rate, self.burst)
            return b.take(cost)

    def forget(self, key):
        with self.lock:
            self.buckets.pop(key, None)


_rest = KeyedLimiter(rate=5, burst=30)


def rest_limited(cost=1.0):
    def deco(fn):
        @wraps(fn)
        def wrapper(*a, **kw):
            if not current_app.config.get('REST_RATE_LIMIT', True):
                return fn(*a, **kw)
            ip = request.remote_addr or ''   # real client IP via ProxyFix behind Render's proxy
            if not _rest.allow(ip, cost):
                return jsonify(error='Too many requests. Slow down a little.'), 429
            return fn(*a, **kw)
        return wrapper
    return deco
