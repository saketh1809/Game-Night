"""Production entry point: gunicorn -c gunicorn.conf.py wsgi:app"""
from app import create_app
from app.extensions import socketio  # noqa: F401

app = create_app()
