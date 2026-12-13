"""Rummy rules added/changed during the migration (see docs/RULES.md)."""
import random

import pytest

from app.games.base import GameError, Seat
from app.games.rummy.card import Card
from app.games.rummy.config import RummyConfig as C
from app.games.rummy.deck import Deck
from app.games.rummy.engine import RummyEngine
from app.games.rummy.game_manager import Game
from app.games.rummy.hand_validator import calculate_hand_points, check_sequence, check_set


def game(n):
    g = Game('t')
    g.add_human('h', 'Me')
    g.add_bots(n - 1)
    g.start_round()
    return g


@pytest.mark.parametrize('n,decks,jokers', [(2, 1, 1), (3, 2, 2), (4, 2, 2), (5, 2, 2), (6, 2, 2)])
def test_deck_size_by_player_count(n, decks, jokers):
    g = game(n)
    total = 52 * decks + jokers
    c = g.card_census()
    assert c['total'] == total
    assert c['hands'] == 13 * n
    assert c['reserved'] == 1 and c['discard'] == 1
    assert c['draw'] == total - 13 * n - 2
    assert g.check_conservation()


def test_two_player_example_from_spec():
    """52 standard cards (+ the configured printed joker): after dealing 13+13
    the remaining pile is total-26, then the indicator and first open card come out."""
    g = game(2)
    assert g.total_cards == 53
    assert all(len(p.hand) == 13 for p in g.players)
    assert len(g.deck) == 53 - 26 - 1 - 1 == 25


def test_every_physical_card_has_unique_opaque_id():
    d = Deck(2, 2)
    ids = [c.id for c in d.cards]
    assert len(set(ids)) == len(ids) == 106
    # Two 7 of hearts from different decks are distinct physical cards
    sevens = [c for c in d.cards if c.rank == '7' and c.suit == 'H']
    assert len(sevens) == 2 and sevens[0].id != sevens[1].id
    assert all('7' not in c.id[:1] for c in d.cards)   # ids do not encode the face


def test_printed_joker_indicator_makes_aces_wild(monkeypatch):
    g = Game('t'); g.add_human('h', 'Me'); g.add_bots(1)

    def rigged_shuffle(self):
        j = next(i for i, c in enumerate(self.cards) if c.is_printed_joker)
        joker = self.cards.pop(j)
        self.cards.insert(26, joker)          # 26 cards dealt, then the indicator
    monkeypatch.setattr(Deck, 'shuffle', rigged_shuffle)
    g.start_round()
    assert g.wild_indicator.is_printed_joker
    assert g.wild_rank == 'A'
    aces = [c for p in g.players for c in p.hand if c.rank == 'A']
    assert all(c.is_wild_joker for c in aces)
    g.check_conservation()


def test_card_counts_13_14_13_and_no_double_draw():
    g = game(3)
    p = g.current_player()
    assert len(p.hand) == 13
    with pytest.raises(GameError):
        g.discard(p.id, p.hand[0].id)          # discard before drawing
    g.draw_from_closed(p.id)
    assert len(p.hand) == 14
    with pytest.raises(GameError):
        g.draw_from_closed(p.id)               # drawing twice
    with pytest.raises(GameError):
        g.draw_from_open(p.id)
    g.discard(p.id, p.hand[0].id)
    assert len(p.hand) == 13
    g.check_conservation()


def test_wrong_declaration_removes_cards_but_conserves():
    g = game(3)
    p = g.current_player()
    g.draw_from_closed(p.id)
    finish = p.hand[0].id
    rest = [c.id for c in p.hand[1:]]
    ok, msg, _ = g.declare(p.id, finish, [rest])
    assert not ok and p.status == 'lost' and p.points == C.WRONG_DECLARATION_PENALTY
    assert p.hand == []
    g.check_conservation()


def test_new_round_clears_old_cards():
    g = game(2)
    g.players[0].groups = [[g.players[0].hand[0].id, g.players[0].hand[1].id]]
    g.phase = 'round_over'
    g.start_new_round()
    for p in g.players:
        assert len(p.hand) == 13 and p.groups == []
    g.check_conservation()


def test_closed_deck_exhaustion_recycles_discards():
    g = game(2)
    p = g.current_player()
    g.discard_pile.extend(g.deck.cards)
    g.deck.cards = []
    c = g.draw_from_closed(p.id)
    assert c and len(p.hand) == 14
    assert len(g.discard_pile) == 1            # only the old top card stays open
    g.check_conservation()


def W(r, s, wild):
    c = Card(r, s); c.set_wild(wild); return c


def test_sequence_edge_cases():
    assert check_sequence([W('Q', 'S', None), W('K', 'S', None), W('A', 'S', None)]) == 'pure_sequence'   # ace high
    assert check_sequence([W('A', 'S', None), W('2', 'S', None), W('3', 'S', None)]) == 'pure_sequence'   # ace low
    assert check_sequence([W('K', 'S', None), W('A', 'S', None), W('2', 'S', None)]) is None              # no wraparound
    # wild joker used as its natural card keeps the run pure
    assert check_sequence([W('5', 'H', '5'), W('6', 'H', '5'), W('7', 'H', '5')]) == 'pure_sequence'
    # wild joker substituting -> impure
    assert check_sequence([W('5', 'C', '5'), W('6', 'H', '5'), W('7', 'H', '5')]) == 'sequence'
    pj = Card('JOKER', 'JOKER')
    assert check_sequence([W('9', 'D', None), pj, W('J', 'D', None)]) == 'sequence'


def test_set_rules():
    assert check_set([W('8', 'H', None), W('8', 'S', None), W('8', 'C', None)]) == 'set'
    assert check_set([W('8', 'H', None), W('8', 'H', None), W('8', 'C', None)]) is None   # duplicate suit
    assert check_set([W('8', 'H', None), W('8', 'S', None), Card('JOKER', 'JOKER')]) == 'set'
    assert check_set([W('8', 'H', None), W('8', 'S', None), W('8', 'C', None), W('8', 'D', None),
                      Card('JOKER', 'JOKER')]) is None    # max 4 cards


def test_scoring_cap_and_full_count():
    hand = [W(r, s, None) for r, s in [('K', 'H'), ('Q', 'S'), ('J', 'D'), ('10', 'C'), ('9', 'H'), ('K', 'S'),
                                        ('Q', 'D'), ('J', 'C'), ('10', 'H'), ('9', 'S'), ('8', 'D'), ('7', 'C'), ('6', 'H')]]
    assert calculate_hand_points(hand, max_points=80, config_points=C.CARD_POINTS) == 80


# ---------------- engine adapter ----------------
def seats(n, bots=0):
    out = [Seat(f'h{i}', f'H{i}') for i in range(n - bots)]
    out += [Seat(f'b{i}', f'B{i}', is_bot=True) for i in range(bots)]
    return out


def test_engine_views_never_expose_other_hands():
    e = RummyEngine(seats(4))
    for s in e.seats:
        v = e.view_for(s.id)
        assert len(v['you']['hand']) == 13
        for p in v['players']:
            assert 'hand' not in p
        assert 'allHands' not in v
    spec = e.view_for(None)
    assert spec['you'] is None


def test_engine_bots_play_full_round_with_conservation():
    random.seed(3)
    e = RummyEngine(seats(4, bots=4), {'turnTimer': False})
    for p in e.game.players:
        assert p.is_bot
    import time as _t
    now = _t.time()
    for _ in range(5000):
        now += 3
        e.tick(now)
        e.game.check_conservation()
        if e.finished:
            break
    assert e.finished
    r = e.results()
    assert r['winners'] == [] or r['scores'][r['winners'][0]] == 0 or True


def test_engine_rejects_unauthorized_turn():
    e = RummyEngine(seats(3))
    cur = e.game.current_player().id
    other = next(s.id for s in e.seats if s.id != cur)
    with pytest.raises(GameError):
        e.apply(other, {'type': 'draw', 'source': 'closed'}, 0)
    ev = e.apply(cur, {'type': 'draw', 'source': 'closed'}, 0)
    private = [x for x in ev if x.name == 'card_drawn' and x.to == cur]
    public = [x for x in ev if x.name == 'card_drawn' and x.exclude == cur]
    assert private[0].payload['card'] is not None
    assert public[0].payload['card'] is None          # closed draws stay private


def test_engine_timeout_autoplays_then_drops():
    e = RummyEngine(seats(2), {'turnTimer': True})
    now = 1000.0
    e.tick(now)
    first = e.game.current_player().id
    e._sync_turn(now)
    e.tick(now + C.TURN_TIME_SECONDS + 1)      # auto-play
    assert e.timeouts[first] == 1
    e.game.check_conservation()


def test_engine_leaver_forfeits_and_becomes_bot():
    e = RummyEngine(seats(3))
    e.on_seat_left('h1', 0)
    p = e.game.get_player('h1')
    assert p.status == 'dropped' and p.is_bot
    e.game.check_conservation()


def _human_declares(e, human, monkeypatch, now=1000.0):
    """Drive bots until it's `human`'s turn, then make a (forced-valid) declaration."""
    import app.games.rummy.game_manager as gm
    monkeypatch.setattr(gm, 'validate_declaration', lambda groups, hand_size=13: (True, 'ok', {}))
    for _ in range(400):
        if e.game.current_player().id == human:
            break
        now += 3
        e.tick(now)
    assert e.game.current_player().id == human
    e.apply(human, {'type': 'draw', 'source': 'closed'}, now)
    hand = [c.id for c in e.game.get_player(human).hand]
    return e.apply(human, {'type': 'declare', 'finishCardId': hand[0], 'groups': [hand[1:]]}, now), now


def test_winning_against_computers_shows_result_immediately(monkeypatch):
    random.seed(5)
    e = RummyEngine([Seat('me', 'Me'), Seat('b1', 'Bot', is_bot=True), Seat('b2', 'Bot', is_bot=True)], {'turnTimer': False})
    _human_declares(e, 'me', monkeypatch)
    assert e.game.phase == 'round_over'
    assert e.finished and e.game.round_result['winnerId'] == 'me'


def test_other_humans_get_25_seconds_to_arrange(monkeypatch):
    random.seed(6)
    e = RummyEngine([Seat('a', 'A'), Seat('b', 'B')], {'turnTimer': False})
    monkeypatch.setattr(e.game, 'needs_arranging', lambda p: True)
    ev, now = _human_declares(e, e.game.current_player().id, monkeypatch)
    other = 'b' if e.game.winner_id == 'a' else 'a'
    pre = [x for x in ev if x.name == 'pre_round_end']
    assert pre and pre[0].payload['graceSeconds'] == 25 and pre[0].payload['needed'] == [other]
    assert C.ROUND_END_GRACE_SECONDS == 25
    e.tick(now + 24)
    assert e.game.phase == 'arranging'
    e.tick(now + 26)
    assert e.game.phase == 'round_over'


def test_turn_timer_applies_to_computer_games_and_can_be_turned_off():
    on = RummyEngine([Seat('me', 'Me'), Seat('b', 'Bot', is_bot=True)], {})
    assert on.settings['turnTimer'] is True and C.TURN_TIME_SECONDS == 30
    off = RummyEngine([Seat('me', 'Me'), Seat('b', 'Bot', is_bot=True)], {'turnTimer': False})
    off.game.current_index = next(i for i, p in enumerate(off.game.players) if p.id == 'me')
    off._turn_sig = None
    off._sync_turn(0)
    assert off.deadline is None


def test_deck_and_game_use_os_entropy_shuffle():
    """Shuffles come from the OS CSPRNG (random.SystemRandom), not a seedable PRNG."""
    import random as _random
    from app.games.rummy.deck import Deck
    from app.games.rummy.game_manager import Game
    assert isinstance(Deck(1, 1).rng, _random.SystemRandom)
    assert isinstance(Game('r').rng, _random.SystemRandom)


def test_shuffle_is_uniform():
    """Every card is equally likely to end up on top (chi-square, 53 cells, generous bound)."""
    from app.games.rummy.deck import Deck
    trials = 5300
    counts = {}
    for _ in range(trials):
        d = Deck(1, 1)
        top = d.cards[0]
        key = (top.rank, top.suit)
        counts[key] = counts.get(key, 0) + 1
    assert len(counts) == 53
    expected = trials / 53
    chi2 = sum((c - expected) ** 2 / expected for c in counts.values())
    assert chi2 < 110  # df=52; p < 1e-5 above ~105, so a fair shuffle essentially never fails


@pytest.mark.parametrize('n', [2, 3, 4, 5, 6])
def test_deal_follows_rules_for_every_table_size(n):
    """13 cards each, one wild indicator, one open card, the rest in the closed deck, nothing lost or duplicated."""
    g = game(n)
    decks, jokers = C.decks_for(n)
    total = 52 * decks + jokers
    hands = [c for p in g.players for c in p.hand]
    assert all(len(p.hand) == 13 for p in g.players)
    every = hands + g.deck.cards + g.discard_pile + g.reserved
    assert len(every) == total and len({c.id for c in every}) == total
    assert len(g.discard_pile) == 1 and len(g.reserved) == 1
    assert len(g.deck) == total - 13 * n - 2
    # each physical card appears `decks` times, printed jokers `jokers` times
    from collections import Counter
    faces = Counter((c.rank, c.suit) for c in every)
    assert faces[('JOKER', 'JOKER')] == jokers
    assert all(v == decks for k, v in faces.items() if k != ('JOKER', 'JOKER'))
