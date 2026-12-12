"""Environment-specific configuration. Everything sensitive comes from env vars."""
import os
from datetime import timedelta


def _db_url(var='DATABASE_URL', default='sqlite:///gameplatform-dev.db'):
    url = os.environ.get(var, default)
    # Render/Heroku style URLs use the deprecated "postgres://" scheme.
    if url.startswith('postgres://'):
        url = 'postgresql://' + url[len('postgres://'):]
    if url.startswith('postgresql://'):
        url = 'postgresql+psycopg://' + url[len('postgresql://'):]
    return url


class Config:
    ENV_NAME = 'base'
    SECRET_KEY = os.environ.get('SECRET_KEY', 'dev-only-insecure-key-change-me')
    SQLALCHEMY_DATABASE_URI = _db_url()
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    SQLALCHEMY_ENGINE_OPTIONS = {'pool_pre_ping': True}
    REDIS_URL = os.environ.get('REDIS_URL') or None
    # Comma separated list. Empty = same-origin only (the recommended deployment).
    CORS_ORIGINS = [o.strip() for o in os.environ.get('CORS_ORIGINS', '').split(',') if o.strip()]
    # Plain HTML/CSS/JS frontend: frontend/index.html (Jinja template) + frontend/static/.
    FRONTEND_DIR = os.environ.get('FRONTEND_DIR', os.path.join(os.path.dirname(__file__), '..', '..', 'frontend'))
    SHARED_DIR = os.environ.get('SHARED_DIR', os.path.join(os.path.dirname(__file__), '..', '..', 'shared'))
    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SAMESITE = os.environ.get('SESSION_COOKIE_SAMESITE', 'Lax')
    SESSION_COOKIE_SECURE = False
    PERMANENT_SESSION_LIFETIME = 60 * 60 * 24 * 365
    SOCKET_TOKEN_MAX_AGE = 60 * 60 * 24 * 7
    JWT_TTL = timedelta(days=30)
    ROOM_IDLE_TTL = int(os.environ.get('ROOM_IDLE_TTL', 30 * 60))       # no one connected
    ROOM_FINISHED_TTL = int(os.environ.get('ROOM_FINISHED_TTL', 2 * 60 * 60))
    LOBBY_DISCONNECT_TTL = 90
    INGAME_DISCONNECT_TTL = 180          # then the leave policy applies
    HOST_DISCONNECT_GRACE = 30           # then the host role migrates
    LOG_PRIVATE_STATE = False


class DevelopmentConfig(Config):
    ENV_NAME = 'development'
    # Vite dev server (5173) + the backend serving the built app (8000).
    CORS_ORIGINS = Config.CORS_ORIGINS or ['http://localhost:5173', 'http://127.0.0.1:5173',
                                           'http://localhost:8000', 'http://127.0.0.1:8000']


class TestingConfig(Config):
    ENV_NAME = 'testing'
    TESTING = True
    SQLALCHEMY_DATABASE_URI = _db_url('TEST_DATABASE_URL', 'sqlite://')
    REDIS_URL = os.environ.get('TEST_REDIS_URL') or None
    SECRET_KEY = 'test-secret'
    CORS_ORIGINS = ['http://localhost']
    REST_RATE_LIMIT = False        # many simulated devices share one IP in tests


class ProductionConfig(Config):
    ENV_NAME = 'production'
    SESSION_COOKIE_SECURE = os.environ.get('SESSION_COOKIE_SECURE', '1') == '1'
    # A cross-site frontend (separate Render static site) needs SameSite=None.
    SESSION_COOKIE_SAMESITE = os.environ.get('SESSION_COOKIE_SAMESITE', 'Lax')


CONFIGS = {'development': DevelopmentConfig, 'testing': TestingConfig, 'production': ProductionConfig}


def get_config(name=None):
    return CONFIGS.get(name or os.environ.get('APP_ENV', 'development'), DevelopmentConfig)
