"""Application factory."""
import logging
import os

from flask import Flask, jsonify, request

from .config import get_config
from .extensions import db, migrate, socketio


def create_app(config_name=None):
    app = Flask(__name__, static_folder=None)
    cfg = get_config(config_name)
    app.config.from_object(cfg)
    logging.basicConfig(level=logging.INFO if not app.testing else logging.WARNING)
    if app.config['ENV_NAME'] == 'production' and app.config['SECRET_KEY'].startswith('dev-only'):
        raise RuntimeError('SECRET_KEY must be set in production.')

    if os.environ.get('TRUST_PROXY', '1' if app.config['ENV_NAME'] == 'production' else '0') == '1':
        from werkzeug.middleware.proxy_fix import ProxyFix
        app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1)

    db.init_app(app)
    migrate.init_app(app, db, directory=os.path.join(os.path.dirname(__file__), '..', 'migrations'))

    from . import models  # noqa: F401  (register models)

    origins = app.config['CORS_ORIGINS']
    redis_url = app.config['REDIS_URL']
    socketio.init_app(
        app,
        async_mode='threading',
        # None = same-origin only (recommended). A list must then also contain the
        # backend's own public origin, because Engine.IO checks the list strictly.
        cors_allowed_origins=_origin_checker(origins),
        message_queue=redis_url if (redis_url and os.environ.get('SOCKETIO_MESSAGE_QUEUE') == '1') else None,
        ping_interval=20, ping_timeout=30,
        max_http_buffer_size=64 * 1024,
        manage_session=False,
    )

    from .persistence import record_room
    from .realtime.rooms import RoomManager
    from .realtime.store import NullStore, RedisStore
    from .realtime.handlers import register

    store = RedisStore(redis_url, app.config['SECRET_KEY']) if redis_url else NullStore()
    manager = RoomManager(socketio, store, app.config, recorder=lambda room: record_room(app, room))
    app.extensions['room_manager'] = manager
    with app.app_context():
        manager.restore()
    register(socketio, manager)

    from .api.routes import api
    app.register_blueprint(api)

    @app.get('/healthz')
    def healthz():
        return jsonify(status='ok', rooms=len(manager.rooms))

    @app.after_request
    def headers(resp):
        origin = request.headers.get('Origin')
        if origin and origin in origins:
            resp.headers['Access-Control-Allow-Origin'] = origin
            resp.headers['Access-Control-Allow-Credentials'] = 'true'
            resp.headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization'
            resp.headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, PATCH, DELETE, OPTIONS'
            resp.headers['Vary'] = 'Origin'
        resp.headers.setdefault('X-Content-Type-Options', 'nosniff')
        resp.headers.setdefault('Referrer-Policy', 'strict-origin-when-cross-origin')
        resp.headers.setdefault('X-Frame-Options', 'DENY')
        if request.path.startswith('/api/'):
            resp.headers['Cache-Control'] = 'no-store'
        return resp

    @app.route('/api/<path:_any>', methods=['OPTIONS'])
    def preflight(_any):
        return ('', 204)

    # ---- serve the HTML/CSS/JS frontend (same origin, no build step) -------
    from .frontend import register_frontend
    register_frontend(app)

    return app


def _origin_checker(extra_origins):
    """Socket.IO origin check: always accept the page's own origin (same-origin deploys),
    plus any explicitly configured cross-origin frontends (e.g. the Vite dev server)."""
    allowed_extra = set(extra_origins)

    def check(origin, environ):
        if not origin:
            return True  # non-browser clients send no Origin header
        if origin in allowed_extra:
            return True
        host = environ.get('HTTP_X_FORWARDED_HOST', environ.get('HTTP_HOST', '')).split(',')[0].strip()
        scheme = environ.get('HTTP_X_FORWARDED_PROTO', environ.get('wsgi.url_scheme', 'http')).split(',')[0].strip()
        return origin == f'{scheme}://{host}' or origin == f"{environ.get('wsgi.url_scheme', 'http')}://{environ.get('HTTP_HOST', '')}"
    return check
