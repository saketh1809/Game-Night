import os

# Flask-SocketIO (threading mode + simple-websocket) needs a threaded worker.
# Keep ONE worker: live game state is owned by one process (snapshotted to Redis).
bind = f"0.0.0.0:{os.environ.get('PORT', '8000')}"
worker_class = 'gthread'
workers = 1
threads = int(os.environ.get('GUNICORN_THREADS', '100'))
timeout = 120
keepalive = 75
accesslog = '-'
errorlog = '-'
