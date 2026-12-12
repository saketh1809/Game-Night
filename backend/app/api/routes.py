"""REST API. Game play itself happens over Socket.IO (see realtime/handlers.py)."""
import re

from flask import Blueprint, current_app, jsonify, request
from werkzeug.security import check_password_hash, generate_password_hash

from ..auth import current_user, login, socket_token
from ..extensions import db
from ..games.registry import CATALOG
from ..models import Achievement, Match, MatchPlayer, PersonalBest, PlayerStat, Preference, SavedGame, User
from ..realtime.ratelimit import rest_limited
from ..realtime.rooms import clean_name

api = Blueprint('api', __name__, url_prefix='/api')
USERNAME_RE = re.compile(r'^[a-zA-Z0-9_]{3,24}$')
SAVABLE = {'sudoku', 'taboo'}
MAX_JSON = 64 * 1024


def body():
    if request.content_length and request.content_length > MAX_JSON:
        return None
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


@api.get('/health')
def health():
    mgr = current_app.extensions['room_manager']
    db_ok = True
    try:
        db.session.execute(db.text('SELECT 1'))
    except Exception:
        db_ok = False
    return jsonify(status='ok' if db_ok else 'degraded', db=db_ok, redis=mgr.store.ping(),
                   rooms=len(mgr.rooms), env=current_app.config['ENV_NAME'])


@api.post('/session')
@rest_limited()
def session_start():
    user = current_user()
    return jsonify(user=user.to_dict(), socketToken=socket_token(user.id))


@api.patch('/me')
@rest_limited()
def update_me():
    user = current_user()
    data = body()
    if data is None:
        return jsonify(error='Request too large.'), 413
    if 'displayName' in data:
        user.display_name = clean_name(data['displayName'], user.display_name)
    if 'avatar' in data:
        try:
            user.avatar = int(data['avatar']) % 17
        except (TypeError, ValueError):
            return jsonify(error='Invalid avatar.'), 400
    db.session.commit()
    return jsonify(user=user.to_dict())


@api.post('/auth/register')
@rest_limited(cost=5)
def register():
    data = body() or {}
    username = str(data.get('username') or '')
    password = str(data.get('password') or '')
    if not USERNAME_RE.match(username):
        return jsonify(error='Username: 3-24 letters, numbers or _.'), 400
    if len(password) < 8 or len(password) > 128:
        return jsonify(error='Password must be 8-128 characters.'), 400
    if User.query.filter(db.func.lower(User.username) == username.lower()).first():
        return jsonify(error='That username is taken.'), 409
    user = current_user()
    if not user.is_guest:
        return jsonify(error='You are already signed in.'), 400
    user.username = username
    user.password_hash = generate_password_hash(password)
    user.is_guest = False
    if data.get('displayName'):
        user.display_name = clean_name(data['displayName'], username)
    db.session.commit()
    token = login(user)
    return jsonify(user=user.to_dict(), socketToken=socket_token(user.id), accessToken=token, tokenType='Bearer')


@api.post('/auth/login')
@rest_limited(cost=5)
def do_login():
    data = body() or {}
    user = User.query.filter(db.func.lower(User.username) == str(data.get('username') or '').lower()).first()
    if not user or not user.password_hash or not check_password_hash(user.password_hash, str(data.get('password') or '')):
        return jsonify(error='Wrong username or password.'), 401
    token = login(user)
    return jsonify(user=user.to_dict(), socketToken=socket_token(user.id), accessToken=token, tokenType='Bearer')


@api.post('/auth/logout')
def do_logout():
    from flask import session
    session.clear()
    user = current_user()
    return jsonify(user=user.to_dict(), socketToken=socket_token(user.id))


@api.route('/me/preferences', methods=['GET', 'PUT'])
@rest_limited()
def preferences():
    user = current_user()
    pref = db.session.get(Preference, user.id)
    if request.method == 'PUT':
        data = body()
        if data is None:
            return jsonify(error='Request too large.'), 413
        if not pref:
            pref = Preference(user_id=user.id, data={})
            db.session.add(pref)
        pref.data = data.get('preferences') if isinstance(data.get('preferences'), dict) else {}
        db.session.commit()
    return jsonify(preferences=pref.data if pref else None)


@api.get('/me/stats')
@rest_limited()
def stats():
    user = current_user()
    stats = PlayerStat.query.filter_by(user_id=user.id).all()
    bests = PersonalBest.query.filter_by(user_id=user.id).all()
    ach = Achievement.query.filter_by(user_id=user.id).all()
    recent = (db.session.query(MatchPlayer, Match).join(Match).filter(MatchPlayer.user_id == user.id)
              .order_by(Match.ended_at.desc()).limit(20).all())
    return jsonify(
        stats={s.game_type: {'played': s.played, 'won': s.won, 'streak': s.streak, 'bestStreak': s.best_streak}
               for s in stats},
        personalBests=[{'gameType': b.game_type, 'category': b.category, 'value': b.value, 'verified': b.verified}
                       for b in bests],
        achievements=[a.code for a in ach],
        history=[{'gameType': m.game_type, 'mode': m.mode, 'rank': mp.rank, 'won': mp.won, 'score': mp.score,
                  'players': len(m.players), 'endedAt': m.ended_at.isoformat() if m.ended_at else None}
                 for mp, m in recent],
    )


@api.post('/me/solo-result')
@rest_limited()
def solo_result():
    """Solo games run on the device (they work offline), so their results are
    reported by the client and stored as *unverified* personal records."""
    user = current_user()
    data = body() or {}
    game = data.get('gameType')
    if game != 'sudoku':
        return jsonify(error='Unsupported game.'), 400
    diff = data.get('difficulty')
    try:
        secs = int(data.get('seconds'))
    except (TypeError, ValueError):
        return jsonify(error='Invalid time.'), 400
    if diff not in ('easy', 'medium', 'hard', 'expert', 'master', 'grandmaster') or not 20 <= secs <= 86400:
        return jsonify(error='Invalid result.'), 400
    # solo games only keep a best time (stats are for multiplayer games)
    pb = db.session.get(PersonalBest, (user.id, game, diff))
    improved = False
    if not pb:
        db.session.add(PersonalBest(user_id=user.id, game_type=game, category=diff, value=secs, verified=False))
        improved = True
    elif secs < pb.value:
        pb.value, pb.verified, improved = secs, False, True
    db.session.commit()
    return jsonify(personalBest=improved)


@api.route('/me/saved/<game>', methods=['GET', 'PUT', 'DELETE'])
@rest_limited()
def saved(game):
    if game not in SAVABLE:
        return jsonify(error='Unknown game.'), 404
    user = current_user()
    row = db.session.get(SavedGame, (user.id, game))
    if request.method == 'PUT':
        data = body()
        if data is None:
            return jsonify(error='Saved game too large.'), 413
        if not row:
            row = SavedGame(user_id=user.id, game_type=game, data={})
            db.session.add(row)
        row.data = data.get('data') or {}
        db.session.commit()
    elif request.method == 'DELETE':
        if row:
            db.session.delete(row)
            db.session.commit()
        return jsonify(ok=True)
    return jsonify(data=row.data if row else None)


@api.get('/games')
def games():
    return jsonify(games=CATALOG)


@api.get('/rooms/mine')
@rest_limited()
def my_rooms():
    user = current_user()
    mgr = current_app.extensions['room_manager']
    return jsonify(rooms=[{'code': r.code, 'gameType': r.game_type, 'mode': r.mode, 'status': r.status,
                           'players': len(r.humans()) + r.bots + len(r.local_players)}
                          for r in mgr.rooms_for(user.id)])


@api.get('/rooms/<code>')
@rest_limited()
def room_preview(code):
    mgr = current_app.extensions['room_manager']
    r = mgr.get(code)
    if not r or r.mode != 'online':
        return jsonify(error='Room not found.'), 404
    return jsonify(room={'code': r.code, 'gameType': r.game_type, 'status': r.status,
                         'players': r.seat_count(), 'maxPlayers': r.meta['players'][1]})
