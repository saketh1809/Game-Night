"""Guest-first identity.

* Every visitor gets a guest ``User`` row; its id lives in Flask's signed,
  HttpOnly session cookie.
* The Socket.IO connection authenticates with a short-lived signed token
  obtained from ``POST /api/session`` (kept in memory by the client, never in
  the service-worker cache). This also works when the frontend is served from
  another origin.
* Registering turns the current guest into a named account (password hashed
  with werkzeug/scrypt). Accounts sign in with a username + password and get a
  **JWT** (HS256, signed with SECRET_KEY) that the client sends as
  ``Authorization: Bearer <token>``. Guests never need an account: they can
  open a game or a room code, type a name and play.
"""
from datetime import datetime, timezone

import jwt
from flask import current_app, request, session
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer

from .extensions import db
from .models import User


def _serializer():
    return URLSafeTimedSerializer(current_app.config['SECRET_KEY'], salt='socket-auth')


def socket_token(uid):
    return _serializer().dumps(uid)


def uid_from_socket_token(token):
    if not isinstance(token, str) or len(token) > 300:
        return None
    try:
        return _serializer().loads(token, max_age=current_app.config['SOCKET_TOKEN_MAX_AGE'])
    except (BadSignature, SignatureExpired):
        return None


JWT_ALG = 'HS256'


def issue_jwt(user):
    """Access token for a signed-in account."""
    now = datetime.now(timezone.utc)
    claims = {'sub': str(user.id), 'name': user.username, 'typ': 'access', 'iat': now,
              'exp': now + current_app.config['JWT_TTL']}
    return jwt.encode(claims, current_app.config['SECRET_KEY'], algorithm=JWT_ALG)


def user_from_jwt(token):
    if not isinstance(token, str) or len(token) > 2000:
        return None
    try:
        claims = jwt.decode(token, current_app.config['SECRET_KEY'], algorithms=[JWT_ALG],
                            options={'require': ['exp', 'sub']})
    except jwt.PyJWTError:
        return None
    if claims.get('typ') != 'access':
        return None
    user = db.session.get(User, str(claims['sub']))
    return user if user is not None and not user.is_guest else None


def bearer_user():
    header = request.headers.get('Authorization', '')
    if header.startswith('Bearer '):
        return user_from_jwt(header[7:].strip())
    return None


def current_user(create=True):
    user = bearer_user()
    if user is not None:
        user.last_seen = datetime.now(timezone.utc)
        db.session.commit()
        return user
    uid = session.get('uid')
    user = db.session.get(User, uid) if uid else None
    if user is not None and not user.is_guest:
        user = None   # accounts are identified by their JWT, never by the cookie
    if user is None and create:
        user = User(display_name='Guest', is_guest=True)
        db.session.add(user)
        db.session.commit()
        session.permanent = True
        session['uid'] = user.id
    if user is not None:
        user.last_seen = datetime.now(timezone.utc)
        db.session.commit()
    return user


def login(user):
    """Accounts are carried by the JWT; the cookie goes back to (a fresh) guest identity."""
    session.clear()
    return issue_jwt(user)
