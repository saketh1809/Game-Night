"""Rummy adapter: wraps the (migrated) v13 rules engine in the shared
GameEngine interface and owns what used to live in rooms.py -- computer
players, the turn timer and the post-declaration arranging window -- as a
non-blocking state machine driven by ``tick``."""
from __future__ import annotations

import random

from ..base import Event, GameEngine, GameError, Seat, deadline_ms
from .bot_ai import bot_decide_discard, bot_decide_draw, bot_should_declare, bot_should_drop
from .config import RummyConfig
from .game_manager import Game
from .hand_validator import best_effort_arrange, classify_group
from .player import BOT_PERSONALITIES, Player

BOT_STYLES = ('mixed', 'beginner', 'conservative', 'smart', 'aggressive', 'random')


class RummyEngine(GameEngine):
    game_type = 'rummy'
    min_players = RummyConfig.MIN_PLAYERS
    max_players = RummyConfig.MAX_PLAYERS
    supports_bots = True
    leave_policy = 'forfeit'
    host_actions = {'next_round'}

    def __init__(self, seats: list[Seat], settings=None, rng=None, config=RummyConfig):
        super().__init__(seats, settings, rng)
        self.config = config
        self.game = Game(room_id='rummy', config=config, rng=self.rng)
        self.game.joker_mode = self.settings['jokerMode']
        style = self.settings['botStyle']
        bot_i = 0
        for i, s in enumerate(seats):
            if s.is_bot:
                pers = style if style != 'mixed' else BOT_PERSONALITIES[bot_i % len(BOT_PERSONALITIES)]
                bot_i += 1
                self.game.players.append(Player(s.id, s.name, is_bot=True, personality=pers, avatar_index=s.avatar))
            else:
                self.game.players.append(Player(s.id, s.name, avatar_index=s.avatar))
        self.timeouts: dict[str, int] = {}
        self.deadline: float | None = None
        self._turn_sig = None
        self._bot_stage: str | None = None
        self._bot_due = 0.0
        self.arrange_waiting: set[str] = set()
        self.arrange_deadline = 0.0
        self._pending_events: list[Event] = []
        self.game.start_round()
        self.game.check_conservation()

    @classmethod
    def clean_settings(cls, s):
        return {
            'jokerMode': 'closed' if s.get('jokerMode') == 'closed' else 'open',
            'botStyle': s.get('botStyle') if s.get('botStyle') in BOT_STYLES else 'mixed',
            'turnTimer': bool(s.get('turnTimer', True)),
        }

    # ------------------------------------------------------------------ helpers
    @property
    def finished(self):
        return getattr(self, 'game', None) is not None and self.game.phase == 'round_over'

    @finished.setter
    def finished(self, value):   # base __init__ assigns it; phase is the source of truth
        pass

    def current_turn(self):
        g = self.game
        return [g.current_player().id] if g.phase == 'playing' else []

    def _player(self, seat_id) -> Player:
        p = self.game.get_player(seat_id)
        if not p:
            raise GameError('You are not seated at this table.')
        return p

    def _sync_turn(self, now):
        g = self.game
        sig = (g.round_number, g.turn_number, g.phase, g.current_index)
        if sig == self._turn_sig:
            return
        self._turn_sig = sig
        self.deadline = None
        self._bot_stage = None
        if g.phase != 'playing':
            return
        cur = g.current_player()
        if cur.is_bot:
            self._bot_stage = 'draw'
            self._bot_due = now + random.uniform(self.config.BOT_MIN_DELAY, self.config.BOT_MAX_DELAY)
        elif self.settings['turnTimer']:
            self.deadline = now + self.config.TURN_TIME_SECONDS

    def _after(self, now, events):
        """Run after every mutation: open the arranging window, sync the turn."""
        g = self.game
        if g.phase == 'arranging' and not self.arrange_waiting and self.arrange_deadline == 0:
            need = {p.id for p in g.players
                    if p.id != g.winner_id and not p.is_bot and g.needs_arranging(p)}
            if not need:
                g.finalize_round()
            else:
                self.arrange_waiting = need
                self.arrange_deadline = now + self.config.ROUND_END_GRACE_SECONDS
                winner = g.get_player(g.winner_id)
                events.append(Event('pre_round_end', {
                    'graceSeconds': self.config.ROUND_END_GRACE_SECONDS,
                    'winnerId': g.winner_id, 'winnerName': winner.name if winner else None,
                    'needed': sorted(need)}))
        if g.phase == 'round_over':
            self.arrange_waiting = set()
            self.arrange_deadline = 0
        self._sync_turn(now)
        g.check_conservation()
        if g.phase == 'playing':
            events.append(Event('turn_changed', {'seatId': g.current_player().id,
                                                 'deadline': deadline_ms(self.deadline)}))
        return events

    # ------------------------------------------------------------------ actions
    def apply(self, seat_id, action, now):
        g = self.game
        t = action.get('type')
        p = self._player(seat_id)
        ev: list[Event] = []
        if t == 'draw':
            source = 'open' if action.get('source') == 'open' else 'closed'
            open_before = g.open_card()
            card = g.draw_from_open(seat_id) if source == 'open' else g.draw_from_closed(seat_id)
            self.timeouts[seat_id] = 0
            ev.append(Event('card_drawn', {'seatId': seat_id, 'source': source, 'card': card.to_dict()}, to=seat_id))
            ev.append(Event('card_drawn', {'seatId': seat_id, 'source': source,
                                           'card': open_before.to_dict() if source == 'open' else None},
                            exclude=seat_id))
        elif t == 'discard':
            card = g.discard(seat_id, action.get('cardId'))
            self.timeouts[seat_id] = 0
            ev.append(Event('card_discarded', {'seatId': seat_id, 'card': card.to_dict()}))
        elif t == 'rearrange':
            ordered = action.get('orderedIds')
            groups = action.get('groups')
            if not isinstance(ordered, list) or (groups is not None and not isinstance(groups, list)):
                raise GameError('Invalid arrangement.')
            if g.phase not in ('playing', 'arranging'):
                raise GameError('The round is over.')
            g.rearrange(seat_id, [str(x) for x in ordered][:20],
                        [[str(c) for c in grp][:14] for grp in groups[:14] if isinstance(grp, list)] if groups else None)
            return []        # only the owner's view changes; no broadcast event
        elif t == 'drop':
            penalty = g.drop(seat_id)
            ev.append(Event('player_dropped', {'seatId': seat_id, 'penalty': penalty}))
        elif t == 'declare':
            groups = action.get('groups') or []
            if not isinstance(groups, list) or not all(isinstance(x, list) for x in groups):
                raise GameError('Invalid groups.')
            ok, msg, details = g.declare(seat_id, action.get('finishCardId'), groups)
            ev.append(Event('player_declared', {'seatId': seat_id, 'valid': ok, 'message': msg}))
            if not ok:
                ev.append(Event('invalid_declaration', {'message': msg, 'details': details}, to=seat_id))
        elif t == 'reveal_joker':
            rank = g.reveal_wild(seat_id)
            ev.append(Event('joker_revealed', {'seatId': seat_id, 'wildRank': rank}))
        elif t == 'finish_arranging':
            if g.phase != 'arranging':
                raise GameError('Nothing to finish.')
            self.arrange_waiting.discard(seat_id)
            if not self.arrange_waiting:
                g.finalize_round()
        elif t == 'next_round':
            if g.phase != 'round_over':
                raise GameError('The round is still in progress.')
            g.start_new_round()
            self.timeouts.clear()
            ev.append(Event('round_started', {'round': g.round_number}))
        else:
            raise GameError('Unknown action.')
        return self._after(now, ev)

    # ------------------------------------------------------------------ timers / bots
    def tick(self, now):
        g = self.game
        ev: list[Event] = []
        if g.phase == 'arranging':
            if not self.arrange_waiting or now >= self.arrange_deadline:
                g.finalize_round()
                return self._after(now, ev) or [Event('round_scored', {})]
            return []
        if g.phase != 'playing':
            return []
        self._sync_turn(now)
        cur = g.current_player()
        if cur.is_bot and self._bot_stage and now >= self._bot_due:
            return self._bot_step(cur, now)
        if not cur.is_bot and self.deadline and now >= self.deadline:
            return self._on_timeout(cur, now)
        return []

    def _bot_step(self, bot: Player, now):
        g = self.game
        ev: list[Event] = []
        if self._bot_stage == 'draw':
            if bot_should_drop(bot, g.turn_number):
                g.drop(bot.id)
                ev.append(Event('player_dropped', {'seatId': bot.id, 'penalty': None}))
                return self._after(now, ev)
            open_card = g.open_card()
            source = bot_decide_draw(bot, open_card, g.wild_rank)
            if source == 'open' and open_card is not None:
                g.draw_from_open(bot.id)
            else:
                source = 'closed'
                g.draw_from_closed(bot.id)
            ev.append(Event('card_drawn', {'seatId': bot.id, 'source': source,
                                           'card': open_card.to_dict() if source == 'open' else None}))
            self._bot_stage = 'discard'
            self._bot_due = now + random.uniform(0.4, 0.9)
            g.check_conservation()
            return ev
        # discard stage
        if g.joker_mode == 'closed' and not g.wild_revealed:
            if any(len(x) >= 3 and classify_group(x) == 'pure_sequence' for x in best_effort_arrange(bot.hand)):
                g._apply_wild()
                ev.append(Event('joker_revealed', {'seatId': bot.id, 'wildRank': g.wild_rank}))
        valid, finish_id, groups = bot_should_declare(bot)
        if valid:
            ok, message, _ = g.declare(bot.id, finish_id, groups)
            ev.append(Event('player_declared', {'seatId': bot.id, 'valid': ok, 'message': message}))
            return self._after(now, ev)
        card = bot_decide_discard(bot)
        g.discard(bot.id, card.id)
        ev.append(Event('card_discarded', {'seatId': bot.id, 'card': card.to_dict()}))
        return self._after(now, ev)

    def _on_timeout(self, p: Player, now):
        g = self.game
        ev: list[Event] = []
        n = self.timeouts.get(p.id, 0) + 1
        self.timeouts[p.id] = n
        if n >= self.config.MAX_IDLE_TIMEOUTS and not p.has_drawn:
            g.drop(p.id)
            ev.append(Event('auto_action', {'seatId': p.id, 'kind': 'dropped'}))
            ev.append(Event('player_dropped', {'seatId': p.id, 'penalty': None}))
            return self._after(now, ev)
        if not p.has_drawn:
            card = g.draw_from_closed(p.id)
            ev.append(Event('card_drawn', {'seatId': p.id, 'source': 'closed', 'card': card.to_dict()}, to=p.id))
            ev.append(Event('card_drawn', {'seatId': p.id, 'source': 'closed', 'card': None}, exclude=p.id))
        out = bot_decide_discard(p)
        g.discard(p.id, out.id)
        ev.append(Event('card_discarded', {'seatId': p.id, 'card': out.to_dict()}))
        ev.append(Event('auto_action', {'seatId': p.id, 'kind': 'auto'}))
        return self._after(now, ev)

    # ------------------------------------------------------------------ presence
    def on_seat_left(self, seat_id, now):
        g = self.game
        ev: list[Event] = []
        p = g.get_player(seat_id)
        if not p:
            return ev
        if g.phase in ('playing', 'arranging') and p.status == 'active':
            g.forfeit(seat_id)
            ev.append(Event('player_dropped', {'seatId': seat_id, 'penalty': None, 'left': True}))
        self.arrange_waiting.discard(seat_id)
        # From the next deal on, a computer player takes the empty seat.
        p.is_bot = True
        p.personality = 'smart'
        self.replace_with_bot(seat_id)
        p.name = self.seat(seat_id).name
        return self._after(now, ev)

    # ------------------------------------------------------------------ views
    def view_for(self, seat_id):
        g = self.game
        st = g.state_for_player(seat_id)
        if not st.get('you'):
            st['you'] = None
        st['turnDeadline'] = deadline_ms(self.deadline) if g.phase == 'playing' else None
        st['arrangeDeadline'] = deadline_ms(self.arrange_deadline) if g.phase == 'arranging' else None
        st['arrangeNeeded'] = seat_id in self.arrange_waiting
        st['turnSeconds'] = self.config.TURN_TIME_SECONDS
        st.pop('roomId', None)
        return st

    def results(self):
        g = self.game
        if g.phase != 'round_over':
            return None
        order = sorted(g.players, key=lambda p: (p.id != g.winner_id, p.points))
        return {
            'rankings': [p.id for p in order],
            'scores': {p.id: p.points for p in g.players},
            'winners': [g.winner_id] if g.winner_id else [],
            'summary': {'round': g.round_number, 'reason': (g.round_result or {}).get('reason')},
            'lowerIsBetter': True,
        }
