"""PostgreSQL models (SQLite works for tests)."""
import uuid
from datetime import datetime, timezone

from .extensions import db


def _uuid():
    return uuid.uuid4().hex


def _now():
    return datetime.now(timezone.utc)


class User(db.Model):
    __tablename__ = 'users'
    id = db.Column(db.String(32), primary_key=True, default=_uuid)
    display_name = db.Column(db.String(24), nullable=False, default='Guest')
    username = db.Column(db.String(32), unique=True, index=True)
    password_hash = db.Column(db.String(256))
    is_guest = db.Column(db.Boolean, nullable=False, default=True)
    avatar = db.Column(db.Integer, nullable=False, default=0)
    created_at = db.Column(db.DateTime(timezone=True), default=_now, nullable=False)
    last_seen = db.Column(db.DateTime(timezone=True), default=_now, nullable=False)

    def to_dict(self):
        return {'id': self.id, 'displayName': self.display_name, 'username': self.username,
                'isGuest': self.is_guest, 'avatar': self.avatar}


class Preference(db.Model):
    __tablename__ = 'preferences'
    user_id = db.Column(db.String(32), db.ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    data = db.Column(db.JSON, nullable=False, default=dict)
    updated_at = db.Column(db.DateTime(timezone=True), default=_now, onupdate=_now)


class Match(db.Model):
    __tablename__ = 'matches'
    id = db.Column(db.Integer, primary_key=True)
    game_type = db.Column(db.String(16), nullable=False, index=True)
    room_code = db.Column(db.String(8))
    mode = db.Column(db.String(12), nullable=False)
    settings = db.Column(db.JSON, nullable=False, default=dict)
    summary = db.Column(db.JSON, nullable=False, default=dict)
    started_at = db.Column(db.DateTime(timezone=True))
    ended_at = db.Column(db.DateTime(timezone=True), default=_now, index=True)
    players = db.relationship('MatchPlayer', backref='match', cascade='all, delete-orphan')


class MatchPlayer(db.Model):
    __tablename__ = 'match_players'
    id = db.Column(db.Integer, primary_key=True)
    match_id = db.Column(db.Integer, db.ForeignKey('matches.id', ondelete='CASCADE'), nullable=False, index=True)
    user_id = db.Column(db.String(32), db.ForeignKey('users.id', ondelete='SET NULL'), index=True)
    name = db.Column(db.String(32), nullable=False)
    is_bot = db.Column(db.Boolean, default=False, nullable=False)
    rank = db.Column(db.Integer)
    score = db.Column(db.Integer)
    won = db.Column(db.Boolean, default=False, nullable=False)


class PlayerStat(db.Model):
    __tablename__ = 'player_stats'
    user_id = db.Column(db.String(32), db.ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    game_type = db.Column(db.String(16), primary_key=True)
    played = db.Column(db.Integer, default=0, nullable=False)
    won = db.Column(db.Integer, default=0, nullable=False)
    streak = db.Column(db.Integer, default=0, nullable=False)
    best_streak = db.Column(db.Integer, default=0, nullable=False)
    last_played = db.Column(db.DateTime(timezone=True))


class PersonalBest(db.Model):
    __tablename__ = 'personal_bests'
    user_id = db.Column(db.String(32), db.ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    game_type = db.Column(db.String(16), primary_key=True)
    category = db.Column(db.String(24), primary_key=True)     # e.g. sudoku difficulty
    value = db.Column(db.Integer, nullable=False)              # seconds (lower is better)
    verified = db.Column(db.Boolean, default=False, nullable=False)  # server-validated (multiplayer)
    achieved_at = db.Column(db.DateTime(timezone=True), default=_now)


class Achievement(db.Model):
    __tablename__ = 'achievements'
    user_id = db.Column(db.String(32), db.ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    code = db.Column(db.String(32), primary_key=True)
    earned_at = db.Column(db.DateTime(timezone=True), default=_now)


class SavedGame(db.Model):
    __tablename__ = 'saved_games'
    user_id = db.Column(db.String(32), db.ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    game_type = db.Column(db.String(16), primary_key=True)
    data = db.Column(db.JSON, nullable=False)
    updated_at = db.Column(db.DateTime(timezone=True), default=_now, onupdate=_now)
