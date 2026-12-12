import time
import secrets
from ..base import SecureRandom
from .deck import Deck
from .player import Player, BOT_NAMES, BOT_PERSONALITIES
from .hand_validator import (
    validate_declaration, calculate_hand_points, calculate_arranged_points, best_effort_arrange,
    classify_group,
)
from .config import RummyConfig
from ..base import GameError


class Game:
    def __init__(self, room_id, config=None, rng=None):
        self.room_id = room_id
        self.config = config or RummyConfig
        self.rng = rng or SecureRandom()
        self.reserved = []       # cards out of play but accounted for (wild indicator)
        self.total_cards = 0
        self.round_result = None
        self.players = []        # list[Player], index 0 is always the human
        self.deck = None
        self.discard_pile = []   # list[Card], last is top/open card
        self.wild_rank = None
        self.wild_indicator = None
        self.current_index = 0
        self.turn_number = 0
        self.phase = 'lobby'     # lobby | dealing | playing | arranging | round_over
        self.round_number = 1
        self.joker_mode = 'open'      # 'open' = wild card shown from the start; 'closed' = hidden until revealed
        self.wild_revealed = True
        self.winner_id = None
        self._pending_reason = None
        self.created_at = time.time()

    # ---------- setup ----------

    def add_human(self, player_id, name, avatar_index=0):
        p = Player(player_id, name, is_bot=False, avatar_index=avatar_index)
        self.players.append(p)
        return p

    def add_bots(self, count):
        used_names = set()
        for i in range(count):
            name = self.rng.choice([n for n in BOT_NAMES if n not in used_names] or BOT_NAMES)
            used_names.add(name)
            personality = BOT_PERSONALITIES[i % len(BOT_PERSONALITIES)]
            bot_id = f"bot_{i}_{name.lower()}"
            p = Player(bot_id, name, is_bot=True, personality=personality,
                       avatar_index=len(self.players))
            self.players.append(p)

    def start_round(self):
        if len(self.players) < 2:
            raise GameError("Need at least 2 players to start.")

        self.round_start_points = {p.id: p.points for p in self.players}
        num_decks, printed = self.config.decks_for(len(self.players))
        self.deck = Deck(num_decks, printed, rng=self.rng)
        self.total_cards = self.deck.total
        self.discard_pile = []
        self.reserved = []
        self.round_result = None
        self.winner_id = None
        for p in self.players:
            p.hand = []
            p.groups = []
            p.status = 'active'
            p.has_drawn = False
            p.turns_taken = 0

        self.players[0].is_dealer = False
        dealer_idx = (self.round_number - 1) % len(self.players)
        for i, p in enumerate(self.players):
            p.is_dealer = (i == dealer_idx)

        # deal round by round (1 card at a time) - matches a real dealer
        for _round in range(self.config.HAND_SIZE):
            for p in self.players:
                card = self.deck.draw_one()
                if card:
                    p.add_card(card)

        # Automatically arrange every hand after the real round-robin deal.
        suit_order = {'H': 0, 'D': 1, 'C': 2, 'S': 3, 'JOKER': 4}
        for p in self.players:
            p.hand.sort(key=lambda c: (suit_order.get(c.suit, 9), c.rank_value))

        # choose wildcard indicator
        # The indicator is reserved face-up beside the closed deck: it is never
        # drawn, but it stays in the card-conservation count.
        indicator = self.deck.draw_one()
        self.wild_indicator = indicator
        self.reserved = [indicator]
        self.wild_rank = (indicator.rank if not indicator.is_printed_joker
                          else self.config.PRINTED_JOKER_INDICATOR_WILD_RANK)

        # flip first open card
        first_open = self.deck.draw_one()
        if first_open:
            self.discard_pile.append(first_open)

        # Open joker: everyone sees the wild rank from the start.
        # Closed joker: the wild rank stays hidden (and wild cards are ordinary
        # cards) until a player with a pure sequence reveals it, or someone declares.
        self.wild_revealed = (self.joker_mode != 'closed')
        if self.wild_revealed:
            self._apply_wild()

        self.current_index = (dealer_idx + 1) % len(self.players)
        self.turn_number = 1
        self.phase = 'playing'

    def _apply_wild(self):
        for p in self.players:
            for c in p.hand:
                c.set_wild(self.wild_rank)
        for c in self.deck.cards + self.discard_pile:
            c.set_wild(self.wild_rank)
        # The indicator itself is a reserved card, not a joker in anyone's hand.
        self.wild_revealed = True

    def reveal_wild(self, player_id):
        """Closed-joker mode: show the joker. Needs a pure sequence in the player's groups."""
        player = self.get_player(player_id)
        self._assert_turn(player)
        if self.joker_mode != 'closed' or self.wild_revealed:
            raise GameError("The joker is already visible.")
        if not any(k['kind'] == 'pure_sequence' for k in self.group_kinds(player)):
            raise GameError("Group a pure sequence first, then you can show the joker.")
        self._apply_wild()
        return self.wild_rank

    def can_reveal(self, player):
        return (self.joker_mode == 'closed' and not self.wild_revealed and self.phase == 'playing'
                and self.current_player().id == player.id and player.status == 'active'
                and any(k['kind'] == 'pure_sequence' for k in self.group_kinds(player)))

    # ---------- helpers ----------

    def current_player(self):
        return self.players[self.current_index]

    def get_player(self, player_id):
        for p in self.players:
            if p.id == player_id:
                return p
        return None

    def open_card(self):
        return self.discard_pile[-1] if self.discard_pile else None

    def _assert_turn(self, player):
        if self.phase != 'playing':
            raise GameError("Game is not currently active.")
        if self.current_player().id != player.id:
            raise GameError("It's not your turn.")
        if player.status != 'active':
            raise GameError("You are not active in this round.")

    def _next_active_index(self, start_from):
        n = len(self.players)
        idx = start_from
        for _ in range(n):
            idx = (idx + 1) % n
            if self.players[idx].status == 'active':
                return idx
        return start_from

    def advance_turn(self):
        active = [p for p in self.players if p.status == 'active']
        if len(active) <= 1:
            self._end_round(winner=active[0] if active else None, reason='last_standing')
            return
        self.current_index = self._next_active_index(self.current_index)
        self.turn_number += 1
        for p in self.players:
            p.has_drawn = False

    # ---------- actions ----------

    def draw_from_closed(self, player_id):
        player = self.get_player(player_id)
        self._assert_turn(player)
        if player.has_drawn:
            raise GameError("You already drew a card this turn.")
        if len(self.deck) == 0:
            self._reshuffle_discard_into_deck()
        if len(self.deck) == 0:
            raise GameError("No cards left in the closed deck. Take the open card.")
        if len(player.hand) >= self.config.MAX_HAND_SIZE:
            raise GameError("Hand limit reached. You cannot hold more than 14 cards.")
        card = self.deck.draw_one()
        if card is None:
            raise GameError("No cards left to draw.")
        if not player.add_card(card):
            raise GameError("Hand limit reached. You cannot hold more than 14 cards.")
        player.has_drawn = True
        return card

    def draw_from_open(self, player_id):
        player = self.get_player(player_id)
        self._assert_turn(player)
        if player.has_drawn:
            raise GameError("You already drew a card this turn.")
        if not self.discard_pile:
            raise GameError("The open pile is empty.")
        if len(player.hand) >= self.config.MAX_HAND_SIZE:
            raise GameError("Hand limit reached. You cannot hold more than 14 cards.")
        card = self.discard_pile.pop()
        if not player.add_card(card):
            self.discard_pile.append(card)
            raise GameError("Hand limit reached. You cannot hold more than 14 cards.")
        player.has_drawn = True
        return card

    def discard(self, player_id, card_id):
        player = self.get_player(player_id)
        self._assert_turn(player)
        if not player.has_drawn:
            raise GameError("You must draw a card before discarding.")
        if len(player.hand) != self.config.MAX_HAND_SIZE:
            raise GameError("You must hold 14 cards to discard.")
        card = player.remove_card(card_id)
        if card is None:
            raise GameError("Card not found in your hand.")
        self.discard_pile.append(card)
        player.turns_taken += 1
        # Remove the discarded card from any saved visual groups.
        player.groups = [[cid for cid in group if cid != card_id] for group in player.groups]
        player.groups = [group for group in player.groups if len(group) >= 2]
        self.advance_turn()
        return card

    def rearrange(self, player_id, ordered_card_ids, groups=None):
        player = self.get_player(player_id)
        if not player:
            raise GameError("Unknown player.")
        id_to_card = {c.id: c for c in player.hand}
        # A set comparison alone is unsafe: [A,B,...,A] has the same set but
        # duplicates a physical card when rebuilding the hand. Require a true
        # one-to-one permutation of the current hand.
        if (len(ordered_card_ids) != len(id_to_card) or
                len(set(ordered_card_ids)) != len(ordered_card_ids) or
                set(ordered_card_ids) != set(id_to_card.keys())):
            raise GameError("Rearrangement must contain each current card exactly once.")
        player.hand = [id_to_card[i] for i in ordered_card_ids]
        if groups is not None:
            # Groups are a UI arrangement aid. Keep only valid, non-overlapping groups
            # containing at least two cards that actually belong to this hand.
            clean_groups = []
            used = set()
            for group in groups:
                if not isinstance(group, list):
                    continue
                clean = [cid for cid in group if cid in id_to_card and cid not in used]
                if len(clean) >= 2:
                    clean_groups.append(clean)
                    used.update(clean)
            player.groups = clean_groups
        return player.hand

    def drop(self, player_id):
        player = self.get_player(player_id)
        self._assert_turn(player)
        # A drop is only legal at the start of your turn, before you draw.
        # (Holding 14 cards means you have already committed to the turn.)
        if player.has_drawn:
            raise GameError("You can only drop before drawing a card.")
        # First drop = you have not completed a single turn yet this round.
        is_first_drop = (player.turns_taken == 0)
        penalty = (self.config.FIRST_DROP_PENALTY if is_first_drop
                   else self.config.MIDDLE_DROP_PENALTY)
        player.points += penalty
        player.status = 'dropped'
        # The dropped hand leaves play *underneath* the open pile. Putting it on
        # top would expose hidden cards and let opponents pick them up.
        self.discard_pile[0:0] = player.hand
        player.hand = []
        player.groups = []
        self.advance_turn()
        return penalty

    def forfeit(self, player_id):
        """A player leaves / is removed mid-round. Counts as a drop (first or middle
        penalty), their cards go under the open pile, and play continues."""
        player = self.get_player(player_id)
        if not player or player.status != 'active' or self.phase not in ('playing', 'arranging'):
            return None
        if self.phase == 'arranging':
            return None                       # already beaten; round is being scored
        is_current = self.current_player().id == player.id
        if is_current and not player.has_drawn:
            return self.drop(player_id)
        penalty = (self.config.FIRST_DROP_PENALTY if player.turns_taken == 0
                   else self.config.MIDDLE_DROP_PENALTY)
        player.points += penalty
        player.status = 'dropped'
        self.discard_pile[0:0] = player.hand
        player.hand = []
        player.groups = []
        if is_current:
            self.advance_turn()
        else:
            active = [p for p in self.players if p.status == 'active']
            if len(active) <= 1:
                self._end_round(winner=active[0] if active else None, reason='last_standing')
        return penalty

    def declare(self, player_id, finish_card_id, groups_by_id):
        """
        finish_card_id: the one card set aside (equivalent to the final discard).
        groups_by_id: list[list[card_id]] covering the remaining hand-size-1 cards.
        """
        player = self.get_player(player_id)
        self._assert_turn(player)
        if not player.has_drawn:
            raise GameError("You must draw before declaring.")

        id_to_card = {c.id: c for c in player.hand}
        if finish_card_id not in id_to_card:
            raise GameError("Finishing card not found in your hand.")

        flat_ids = [cid for g in groups_by_id for cid in g]
        expected_ids = set(id_to_card.keys()) - {finish_card_id}
        if set(flat_ids) != expected_ids or len(flat_ids) != len(expected_ids):
            raise GameError("Your declaration must group exactly the rest of your hand.")

        if not self.wild_revealed:
            self._apply_wild()          # a declaration always shows the joker
        groups = [[id_to_card[cid] for cid in g] for g in groups_by_id]
        valid, message, details = validate_declaration(groups, hand_size=len(expected_ids))

        if valid:
            player.status = 'won'
            player.groups = groups_by_id
            finish_card = id_to_card[finish_card_id]
            player.remove_card(finish_card_id)
            self.discard_pile.append(finish_card)
            # Don't score anyone yet -- everyone still active gets a grace
            # window to rearrange their own hand first (see finalize_round).
            self._begin_arranging(winner=player, reason='declared')
            return True, message, details
        else:
            player.points += self.config.WRONG_DECLARATION_PENALTY
            player.status = 'lost'
            # A wrong show takes the player out of the deal; their cards leave
            # play under the open pile (hidden), like a drop.
            self.discard_pile[0:0] = player.hand
            player.hand = []
            player.groups = []
            self.advance_turn()
            return False, message, details

    def group_kinds(self, player):
        """Authoritative classification of each of the player's groups."""
        by_id = {c.id: c for c in player.hand}
        out = []
        for ids in player.groups:
            cards = [by_id[cid] for cid in ids if cid in by_id]
            out.append({'ids': list(ids), 'kind': classify_group(cards)})
        return out

    def declare_status(self, player):
        """Can this player declare right now with their *current* arrangement?

        Uses the very same validate_declaration() that declare() uses, so the
        UI can never enable Declare for a hand the server would reject.
        Returns {'ready': bool, 'finishIds': [card ids that may be the finishing
        card], 'reason': str}.
        """
        def no(reason):
            return {'ready': False, 'finishIds': [], 'reason': reason}

        if self.phase != 'playing' or self.current_player().id != player.id:
            return no("Wait for your turn.")
        if player.status != 'active':
            return no("You are out of this round.")
        if not player.has_drawn or len(player.hand) != self.config.MAX_HAND_SIZE:
            return no("Draw a card first.")

        grouped = {cid for g in player.groups for cid in g}
        loose = [c for c in player.hand if c.id not in grouped]
        if len(loose) > 1:
            return no(f"Group your cards: {len(loose)} are still ungrouped (only the finishing card may be loose).")
        candidates = loose if loose else list(player.hand)

        by_id = {c.id: c for c in player.hand}
        finish_ids, last_msg = [], "Your groups are not a valid declaration."
        for cand in candidates:
            groups = [[by_id[cid] for cid in g if cid != cand.id] for g in player.groups]
            groups = [g for g in groups if g]
            ok, msg, _ = validate_declaration(groups, hand_size=len(player.hand) - 1)
            if ok:
                finish_ids.append(cand.id)
            else:
                last_msg = msg
        if finish_ids:
            return {'ready': True, 'finishIds': finish_ids, 'reason': "Ready to declare."}
        return no(last_msg)

    def round_stats(self, player):
        by_id = {c.id: c for c in player.hand}
        groups = player.groups
        if not groups and player.is_bot and player.hand:
            groups = [[c.id for c in g] for g in best_effort_arrange(player.hand)]
        out = {'pure': 0, 'impure': 0, 'sets': 0}
        for ids in groups:
            cards = [by_id[i] for i in ids if i in by_id]
            kind = classify_group(cards) if len(cards) >= 3 else 'invalid'
            if kind == 'pure_sequence': out['pure'] += 1
            elif kind == 'sequence': out['impure'] += 1
            elif kind == 'set': out['sets'] += 1
        return out

    def needs_arranging(self, player):
        """True if rearranging could still lower this player's points."""
        if player.status != 'active' or not player.hand:
            return False
        best = calculate_hand_points(player.hand, self.wild_rank, self.config.CARD_POINTS, self.config.MAX_POINTS)
        cur = calculate_arranged_points(player.hand, player.groups, self.config.CARD_POINTS, self.config.MAX_POINTS)
        return cur > best

    def _begin_arranging(self, winner, reason):
        """Someone just declared. Freeze normal play but keep every other
        active player able to rearrange their own hand for the grace window
        before finalize_round() actually locks in everyone's score."""
        self.phase = 'arranging'
        self.winner_id = winner.id if winner else None
        self._pending_reason = reason

    def finalize_round(self):
        """Lock in scores using each player's *actual current arrangement*
        (not the theoretical optimum) -- called after the grace window ends.
        Safe to call more than once; only does anything while 'arranging'."""
        if self.phase != 'arranging':
            return
        if not self.wild_revealed:
            self._apply_wild()
        winner = self.get_player(self.winner_id)
        for p in self.players:
            if winner and p.id == winner.id:
                continue
            if p.status in ('dropped', 'lost'):
                continue
            groups = p.groups
            if not groups and p.is_bot:
                # Bots have no grouping UI of their own -- give them a fair,
                # reasonable arrangement rather than penalizing them simply
                # for not having used a UI they don't have. The human player
                # is deliberately NOT covered by this: their score should
                # reflect their *own* arranging during the grace window, or
                # they get the full-count penalty, exactly as requested.
                groups = [[c.id for c in g] for g in best_effort_arrange(p.hand)]
                p.groups = groups
            p.points += calculate_arranged_points(
                p.hand, groups, self.config.CARD_POINTS, self.config.MAX_POINTS)
            p.status = 'lost'
        self.phase = 'round_over'
        self.round_result = {
            'winnerId': self.winner_id,
            'reason': self._pending_reason or 'declared',
            'scores': {p.id: p.points for p in self.players},
            'deltas': self._round_deltas(),
        }

    def _reshuffle_discard_into_deck(self):
        if len(self.discard_pile) <= 1:
            return
        top = self.discard_pile.pop()
        rest = self.discard_pile
        self.discard_pile = [top]
        self.rng.shuffle(rest)
        self.deck.add_to_bottom(rest)

    def _end_round(self, winner, reason, groups=None, details=None):
        if not self.wild_revealed:
            self._apply_wild()
        self.phase = 'round_over'
        self.winner_id = winner.id if winner else None
        for p in self.players:
            if winner and p.id == winner.id:
                continue
            if p.status == 'dropped' or p.status == 'lost':
                continue
            p.points += calculate_hand_points(
                p.hand, self.wild_rank, self.config.CARD_POINTS, self.config.MAX_POINTS)
            p.status = 'lost'
        self.round_result = {
            'winnerId': self.winner_id,
            'reason': reason,
            'scores': {p.id: p.points for p in self.players},
            'deltas': self._round_deltas(),
        }

    def _round_deltas(self):
        start = getattr(self, 'round_start_points', None) or {}
        return {p.id: p.points - start.get(p.id, p.points) for p in self.players}

    def start_new_round(self):
        self.round_number += 1
        self.start_round()

    # ---------- invariants ----------

    def card_census(self):
        """Where every physical card is. Used by tests and a debug assertion."""
        hands = sum(len(p.hand) for p in self.players)
        return {
            'total': self.total_cards, 'hands': hands, 'draw': len(self.deck) if self.deck else 0,
            'discard': len(self.discard_pile), 'reserved': len(self.reserved),
        }

    def check_conservation(self):
        c = self.card_census()
        ids = [x.id for p in self.players for x in p.hand] + \
              [x.id for x in (self.deck.cards if self.deck else [])] + \
              [x.id for x in self.discard_pile] + [x.id for x in self.reserved]
        ok = (c['hands'] + c['draw'] + c['discard'] + c['reserved'] == c['total']
              and len(ids) == len(set(ids)))
        if not ok:
            raise AssertionError(f'Card conservation violated: {c}')
        return True

    # ---------- serialization ----------

    def public_state(self):
        return {
            'roomId': self.room_id,
            'phase': self.phase,
            'players': [p.to_public_dict() for p in self.players],
            'currentPlayerId': self.current_player().id if self.players and self.phase == 'playing' else None,
            'openCard': self.open_card().to_dict() if self.open_card() else None,
            'closedCount': len(self.deck) if self.deck else 0,
            'discardCount': len(self.discard_pile),
            'deckInfo': {'decks': self.config.decks_for(len(self.players))[0],
                         'printedJokers': self.config.decks_for(len(self.players))[1],
                         'total': self.total_cards},
            'jokerMode': self.joker_mode,
            'wildRevealed': self.wild_revealed,
            'wildRank': self.wild_rank if self.wild_revealed else None,
            'wildIndicator': self.wild_indicator.to_dict() if (self.wild_indicator and self.wild_revealed) else None,
            'turnNumber': self.turn_number,
            'roundNumber': self.round_number,
            'winnerId': self.winner_id,
            'rules': {
                'handSize': self.config.HAND_SIZE,
                'maxHandSize': self.config.MAX_HAND_SIZE,
                'maxPoints': self.config.MAX_POINTS,
                'firstDrop': self.config.FIRST_DROP_PENALTY,
                'middleDrop': self.config.MIDDLE_DROP_PENALTY,
                'wrongDeclaration': self.config.WRONG_DECLARATION_PENALTY,
            },
        }

    def state_for_player(self, player_id):
        state = self.public_state()
        player = self.get_player(player_id)
        state['you'] = player.to_private_dict() if player else None
        if player:
            state['you']['currentPoints'] = calculate_arranged_points(
                player.hand, player.groups, self.config.CARD_POINTS, self.config.MAX_POINTS)
            state['you']['groupKinds'] = self.group_kinds(player)
            state['you']['declare'] = self.declare_status(player)
            state['you']['turnsTaken'] = player.turns_taken
            state['you']['canReveal'] = self.can_reveal(player)
        if self.phase == 'round_over':
            state['roundResult'] = getattr(self, 'round_result', None)
            state['allHands'] = {p.id: [c.to_dict() for c in p.hand] for p in self.players}
            state['allGroups'] = {p.id: p.groups for p in self.players}
            state['allStats'] = {p.id: self.round_stats(p) for p in self.players}
        return state
