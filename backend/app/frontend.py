"""Serves the plain HTML/CSS/JavaScript frontend from Flask.

Layout (no build step, no Node.js required):
    frontend/index.html        Jinja template for every page (client-side routing)
    frontend/static/css, js    the app itself (native ES modules)
    frontend/static/vendor     socket.io-client, morphdom, canvas-confetti (vendored ES modules)
    frontend/static/sounds, icons
    shared/*.json              puzzle bank and word list, shared with the game engines (/data/...)

The service worker (/sw.js) and the web manifest are rendered by Flask, so their
version string changes automatically whenever any static file changes.
"""
import hashlib
import json
import os

from flask import abort, jsonify, render_template, send_from_directory
from jinja2 import ChoiceLoader, FileSystemLoader

# Files every page needs; the service worker precaches these for offline play.
DATA_FILES = ('sudoku_bank.json', 'taboo_words.json')
NO_CACHE_EXT = ('.js', '.css', '.html', '.json')


def _static_files(static_dir):
    out = []
    for root, _dirs, files in os.walk(static_dir):
        for f in files:
            full = os.path.join(root, f)
            out.append(os.path.relpath(full, static_dir).replace(os.sep, '/'))
    return sorted(out)


def _fingerprint(static_dir, shared_dir):
    h = hashlib.sha1()
    for rel in _static_files(static_dir):
        st = os.stat(os.path.join(static_dir, rel))
        h.update(f'{rel}:{st.st_size}:{int(st.st_mtime)}'.encode())
    for f in DATA_FILES:
        p = os.path.join(shared_dir, f)
        if os.path.isfile(p):
            st = os.stat(p)
            h.update(f'{f}:{st.st_size}:{int(st.st_mtime)}'.encode())
    return h.hexdigest()[:12]


def register_frontend(app):
    front = os.path.abspath(app.config['FRONTEND_DIR'])
    static_dir = os.path.join(front, 'static')
    shared_dir = os.path.abspath(app.config['SHARED_DIR'])
    # index.html and sw.js are Jinja templates living in frontend/.
    app.jinja_loader = ChoiceLoader([FileSystemLoader(front)] + ([app.jinja_loader] if app.jinja_loader else []))

    state = {'version': None}

    def version():
        # Recompute in debug so edits show up immediately; cache in production.
        if state['version'] is None or app.debug:
            state['version'] = _fingerprint(static_dir, shared_dir) if os.path.isdir(static_dir) else 'dev'
        return state['version']

    def nocache(resp):
        resp.headers['Cache-Control'] = 'no-cache'
        return resp

    @app.get('/static/<path:path>')
    def static_files(path):
        if not os.path.isfile(os.path.join(static_dir, path)):
            abort(404)
        resp = send_from_directory(static_dir, path)
        if path.endswith(NO_CACHE_EXT):
            nocache(resp)                      # revalidated with ETag on every load
        else:
            resp.headers['Cache-Control'] = 'public, max-age=604800'
        return resp

    @app.get('/data/<name>')
    def data_files(name):
        if name not in DATA_FILES:
            abort(404)
        return nocache(send_from_directory(shared_dir, name))

    @app.get('/favicon.png')
    def favicon():
        return send_from_directory(static_dir, 'favicon.png')

    @app.get('/manifest.webmanifest')
    def manifest():
        body = {
            'id': '/', 'name': 'Game Night — Play together', 'short_name': 'Game Night',
            'description': 'Rummy, Sudoku, Ludo, Snakes & Ladders and Taboo with friends on any device.',
            'start_url': '/', 'scope': '/', 'display': 'standalone', 'orientation': 'any',
            'background_color': '#0b1020', 'theme_color': '#111827', 'categories': ['games', 'entertainment'],
            'icons': [
                {'src': '/static/icons/icon-192.png', 'sizes': '192x192', 'type': 'image/png'},
                {'src': '/static/icons/icon-512.png', 'sizes': '512x512', 'type': 'image/png'},
                {'src': '/static/icons/maskable-512.png', 'sizes': '512x512', 'type': 'image/png', 'purpose': 'maskable'},
            ],
        }
        resp = app.response_class(json.dumps(body), mimetype='application/manifest+json')
        return nocache(resp)

    @app.get('/sw.js')
    def service_worker():
        files = ['/static/' + f for f in _static_files(static_dir) if not f.endswith('.map')]
        files += ['/data/' + f for f in DATA_FILES]
        body = render_template('sw.js', version=version(), precache=json.dumps(['/'] + files))
        resp = app.response_class(body, mimetype='application/javascript')
        resp.headers['Service-Worker-Allowed'] = '/'
        return nocache(resp)

    @app.get('/')
    @app.get('/<path:path>')
    def spa(path=''):
        if path.startswith(('api/', 'socket.io', 'static/', 'data/')):
            return jsonify(error='Not found'), 404
        if not os.path.isfile(os.path.join(front, 'index.html')):
            return jsonify(error='Frontend missing: expected frontend/index.html'), 404
        resp = app.make_response(render_template('index.html', v=version(), env=app.config['ENV_NAME']))
        return nocache(resp)

