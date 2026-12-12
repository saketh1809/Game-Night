"""Writes finished games to PostgreSQL (history, stats, personal bests, achievements)."""
import logging
from datetime import datetime, timezone

from .extensions import db
from .models import Achievement, Match, MatchPlayer, PersonalBest, PlayerStat, User

log = logging.getLogger(__name__)


def _award(uid, code):
    if not db.session.get(Achievement, (uid, code)):
        db.session.add(Achievement(user_id=uid, code=code))


def record_room(app, room):
    """Called by the room manager when a game finishes (room lock held)."""
    res = room.results or {}
    engine = room.engine
    if not engine or not res:
        return
    with app.app_context():
        try:
            match = Match(game_type=room.game_type, room_code=room.code, mode=room.mode,
                          settings=room.settings, summary=res.get('summary') or {},
                          started_at=datetime.fromtimestamp(room.started_at, timezone.utc) if room.started_at else None)
            db.session.add(match)
            rankings = res.get('rankings', [])
            winners = set(res.get('winners', []))
            for seat in engine.seats:
                m = room.member_by_seat(seat.id)
                # local pass-and-play seats belong to the host's device; only the first counts for stats
                uid = m.uid if (m and not seat.is_bot and m.seats and m.seats[0] == seat.id) else None
                if uid and not db.session.get(User, uid):
                    uid = None
                rank = rankings.index(seat.id) + 1 if seat.id in rankings else None
                won = seat.id in winners
                score = (res.get('scores') or {}).get(seat.id)
                db.session.add(MatchPlayer(match=match, user_id=uid, name=seat.name[:32], is_bot=seat.is_bot,
                                           rank=rank, score=score if isinstance(score, int) else None, won=won))
                if not uid or room.mode != 'online':
                    continue   # stats are kept for multiplayer (online) games only
                st = db.session.get(PlayerStat, (uid, room.game_type))
                if not st:
                    st = PlayerStat(user_id=uid, game_type=room.game_type, played=0, won=0, streak=0, best_streak=0)
                    db.session.add(st)
                st.played += 1
                st.last_played = datetime.now(timezone.utc)
                if won:
                    st.won += 1
                    st.streak += 1
                    st.best_streak = max(st.best_streak, st.streak)
                    _award(uid, f'first_win_{room.game_type}')
                    if st.streak >= 3:
                        _award(uid, 'streak_3')
                else:
                    st.streak = 0
                if st.played >= 10:
                    _award(uid, f'regular_{room.game_type}')
                if room.game_type == 'sudoku' and won and room.settings.get('mode') == 'competitive':
                    secs = (res.get('summary') or {}).get('seconds')
                    if isinstance(secs, int) and secs > 0:
                        cat = room.settings.get('difficulty', 'medium')
                        pb = db.session.get(PersonalBest, (uid, 'sudoku', cat))
                        if not pb or secs < pb.value:
                            if pb:
                                pb.value, pb.verified = secs, True
                            else:
                                db.session.add(PersonalBest(user_id=uid, game_type='sudoku', category=cat,
                                                            value=secs, verified=True))
            db.session.commit()
        except Exception:
            db.session.rollback()
            log.exception('failed to record match')
