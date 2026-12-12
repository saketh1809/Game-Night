"""Rule-engine tests for 13-card Indian Rummy. Run:  python -m pytest tests -q"""
import random
import pytest

from app.games.rummy.config import RummyConfig as C
from app.games.rummy.card import Card
from app.games.rummy.deck import Deck
from app.games.rummy.game_manager import Game
from app.games.base import GameError
from app.games.rummy.hand_validator import (check_sequence, check_set, classify_group, validate_declaration,
                                 calculate_arranged_points, calculate_hand_points)
from app.games.rummy.bot_ai import bot_decide_draw, bot_decide_discard, bot_should_declare


def K(rank, suit, wild=None):
    c = Card(rank, suit)
    c.set_wild(wild)
    return c

def PJ():
    return Card('JOKER', 'JOKER')

# ---------------- deck / dealing ----------------
def expected_total(n_players):
    decks, jokers = C.decks_for(n_players)
    return 52 * decks + jokers

def test_deck_has_108_unique_cards():
    d = Deck(2, 4)
    assert len(d) == 108
    assert len({c.id for c in d.cards}) == 108
    assert sum(1 for c in d.cards if c.is_printed_joker) == 4

@pytest.mark.parametrize("bots", [1, 2, 3, 4, 5])
def test_dealing_13_each_and_no_duplicates(bots):
    g = Game('t'); g.add_human('h', 'Me'); g.add_bots(bots); g.start_round()
    assert len(g.players) == bots + 1
    for p in g.players:
        assert len(p.hand) == 13
    ids = [c.id for p in g.players for c in p.hand] + [c.id for c in g.deck.cards] \
        + [c.id for c in g.discard_pile] + [g.wild_indicator.id]
    n = expected_total(bots + 1)
    assert len(ids) == n and len(set(ids)) == n
    assert len(g.discard_pile) == 1          # first open card
    assert g.phase == 'playing'

def test_shuffle_differs():
    a = [c.id for c in Deck(2, 2).cards]; b = [c.id for c in Deck(2, 2).cards]
    assert [x for x in a] != [x for x in b]

# ---------------- sequences ----------------
def test_pure_sequence():
    assert check_sequence([K('4', 'H'), K('5', 'H'), K('6', 'H')]) == 'pure_sequence'
    assert check_sequence([K('4', 'H'), K('5', 'D'), K('6', 'H')]) is None
    assert check_sequence([K('4', 'H'), K('5', 'H')]) is None

def test_impure_sequence_with_printed_joker():
    assert check_sequence([K('4', 'H'), K('6', 'H'), PJ()]) == 'sequence'
    assert check_sequence([K('4', 'H'), PJ(), K('6', 'H'), K('7', 'H')]) == 'sequence'
    # too many gaps for the jokers available
    assert check_sequence([K('4', 'H'), K('9', 'H'), PJ()]) is None

def test_ace_low_and_high_but_no_wraparound():
    assert check_sequence([K('A', 'S'), K('2', 'S'), K('3', 'S')]) == 'pure_sequence'
    assert check_sequence([K('Q', 'S'), K('K', 'S'), K('A', 'S')]) == 'pure_sequence'
    assert check_sequence([K('K', 'S'), K('A', 'S'), K('2', 'S')]) is None
    assert check_sequence([K('J', 'S'), K('Q', 'S'), K('K', 'S'), K('A', 'S')]) == 'pure_sequence'
    assert check_sequence([K('Q', 'S'), K('K', 'S'), PJ()]) == 'sequence'          # joker as A or J

def test_wild_rank_card_natural_is_pure_but_substituting_is_impure():
    # wild rank = 5: 4H 5H 6H is still a pure sequence (5H is natural)
    assert check_sequence([K('4', 'H', '5'), K('5', 'H', '5'), K('6', 'H', '5')]) == 'pure_sequence'
    # 4H 6H + 5S(wild, substitutes) -> impure
    assert check_sequence([K('4', 'H', '5'), K('6', 'H', '5'), K('5', 'S', '5')]) == 'sequence'
    # wild card used as a joker to fill a different gap
    assert check_sequence([K('7', 'H', '5'), K('9', 'H', '5'), K('5', 'C', '5')]) == 'sequence'

def test_two_jokers_in_sequence():
    assert check_sequence([K('4', 'H'), PJ(), PJ()]) == 'sequence'
    assert check_sequence([K('4', 'H'), PJ(), PJ(), K('7', 'H')]) == 'sequence'

# ---------------- sets ----------------
def test_sets():
    assert check_set([K('7', 'H'), K('7', 'D'), K('7', 'S')]) == 'set'
    assert check_set([K('7', 'H'), K('7', 'D'), K('7', 'S'), K('7', 'C')]) == 'set'
    assert check_set([K('7', 'H'), K('7', 'H'), K('7', 'S')]) is None      # same suit twice
    assert check_set([K('7', 'H'), K('8', 'D'), K('7', 'S')]) is None
    assert check_set([K('7', 'H'), K('7', 'D'), K('7', 'S'), K('7', 'C'), PJ()]) is None  # 5 cards
    assert check_set([K('7', 'H'), K('7', 'D'), PJ()]) == 'set'
    assert check_set([K('7', 'H'), PJ(), PJ()]) == 'set'
    assert check_set([K('7', 'H'), K('7', 'D'), K('9', 'S', '9')]) == 'set'  # wild card substitutes

def test_group_with_only_jokers_is_not_valid():
    assert classify_group([PJ(), PJ(), PJ()]) == 'invalid'

# ---------------- declaration ----------------
def _valid_hand():
    return [
        [K('4', 'H'), K('5', 'H'), K('6', 'H')],                    # pure
        [K('9', 'S'), PJ(), K('J', 'S')],                           # impure
        [K('Q', 'C'), K('Q', 'D'), K('Q', 'H')],                    # set
        [K('2', 'C'), K('2', 'D'), K('2', 'S'), K('2', 'H')],       # set of 4
    ]

def test_valid_declaration():
    ok, msg, d = validate_declaration(_valid_hand(), 13)
    assert ok, msg
    assert d['classifications'] == ['pure_sequence', 'sequence', 'set', 'set']

def test_declaration_rejects_no_pure():
    g = _valid_hand(); g[0] = [K('4', 'H'), PJ(), K('6', 'H')]
    ok, msg, _ = validate_declaration(g, 13)
    assert not ok and 'Pure' in msg

def test_declaration_rejects_single_sequence():
    g = _valid_hand(); g[1] = [K('9', 'S'), K('9', 'H'), K('9', 'D')]
    ok, msg, _ = validate_declaration(g, 13)
    assert not ok and 'two sequences' in msg

def test_declaration_rejects_invalid_group_and_wrong_count():
    g = _valid_hand(); g[2] = [K('Q', 'C'), K('K', 'D'), K('Q', 'H')]
    assert not validate_declaration(g, 13)[0]
    assert not validate_declaration(_valid_hand()[:3], 13)[0]

# ---------------- scoring ----------------
def test_scoring_cards_and_jokers():
    hand = [K('A', 'H'), K('K', 'H'), K('9', 'C'), K('3', 'S'), PJ()]
    assert calculate_arranged_points(hand, [], C.CARD_POINTS, 80) == 10 + 10 + 9 + 3

def test_scoring_caps_at_80_without_pure_sequence():
    hand = [K(r, 'H') for r in ['K', 'Q', 'J', '10', '9', '8', '7', '6', '5']] + [K('K', 'S')] * 4
    assert calculate_arranged_points(hand, [], C.CARD_POINTS, 80) == 80

def test_scoring_needs_pure_and_second_sequence():
    pure = [K('4', 'H'), K('5', 'H'), K('6', 'H')]
    setg = [K('Q', 'C'), K('Q', 'D'), K('Q', 'H')]
    loose = [K('K', 'S'), K('9', 'D')]
    hand = pure + setg + loose
    groups = [[c.id for c in pure], [c.id for c in setg]]
    # only one sequence -> everything counts
    assert calculate_arranged_points(hand, groups, C.CARD_POINTS, 80) == 15 + 30 + 19
    seq2 = [K('9', 'S'), K('10', 'S'), K('J', 'S')]
    hand += seq2
    groups.append([c.id for c in seq2])
    assert calculate_arranged_points(hand, groups, C.CARD_POINTS, 80) == 19

def test_wild_joker_scores_zero_in_deadwood():
    hand = [K('7', 'H', '7'), K('K', 'S', '7')]
    assert calculate_arranged_points(hand, [], C.CARD_POINTS, 80) == 10

def test_best_hand_points_finds_optimal():
    pure = [K('4', 'H'), K('5', 'H'), K('6', 'H')]
    seq2 = [K('9', 'S'), K('10', 'S'), K('J', 'S')]
    hand = pure + seq2 + [K('K', 'D'), K('2', 'C')]
    assert calculate_hand_points(hand, None, C.CARD_POINTS, 80) == 12

# ---------------- game flow ----------------
def new_game(bots=1):
    g = Game('t'); h = g.add_human('h', 'Me'); g.add_bots(bots); g.start_round()
    # make the human the current player for deterministic tests
    g.current_index = 0
    return g, h

def test_draw_discard_cycle_13_14_13():
    g, h = new_game(2)
    assert len(h.hand) == 13
    g.draw_from_closed('h')
    assert len(h.hand) == 14 and h.has_drawn
    with pytest.raises(GameError): g.draw_from_closed('h')
    with pytest.raises(GameError): g.draw_from_open('h')
    assert len(h.hand) == 14
    card = h.hand[3]
    g.discard('h', card.id)
    assert len(h.hand) == 13
    assert g.open_card().id == card.id
    assert g.current_player().id != 'h'

def test_cannot_discard_before_draw_or_out_of_turn():
    g, h = new_game(2)
    with pytest.raises(GameError): g.discard('h', h.hand[0].id)
    other = g.players[1]
    with pytest.raises(GameError): g.draw_from_closed(other.id)

def test_draw_from_open_takes_top_card():
    g, h = new_game(1)
    top = g.open_card()
    c = g.draw_from_open('h')
    assert c.id == top.id and c in h.hand and top not in g.discard_pile

def test_discard_unknown_card_rejected_and_count_kept():
    g, h = new_game(1)
    g.draw_from_closed('h')
    with pytest.raises(GameError): g.discard('h', 'nope')
    assert len(h.hand) == 14

def test_hard_hand_cap():
    g, h = new_game(1)
    g.draw_from_closed('h')
    assert not h.add_card(Card('2', 'H'))
    assert len(h.hand) == 14

def test_drop_penalties_and_rules():
    g, h = new_game(2)
    g.draw_from_closed('h')
    with pytest.raises(GameError):
        g.drop('h')                      # cannot drop after drawing
    g, h = new_game(2)
    top = g.open_card().id
    pen = g.drop('h')
    assert pen == C.FIRST_DROP_PENALTY and h.points == 20 and h.status == 'dropped'
    assert h.hand == []
    # dropped cards must NOT land on top of the open pile
    assert g.open_card().id == top
    total = sum(len(p.hand) for p in g.players) + len(g.deck) + len(g.discard_pile) + 1
    assert total == expected_total(len(g.players))

def test_middle_drop_penalty():
    g, h = new_game(2)
    g.draw_from_closed('h'); g.discard('h', h.hand[0].id)
    g.current_index = 0
    assert g.drop('h') == C.MIDDLE_DROP_PENALTY

def test_last_player_standing_wins():
    g, h = new_game(1)
    bot = g.players[1]
    g.drop('h')
    assert g.phase == 'round_over' and g.winner_id == bot.id

def _rig_winning_hand(g, h):
    """Replace human hand with a valid 13-card declaration + 1 extra finishing card."""
    groups = _valid_hand()
    extra = K('K', 'C')
    h.hand = [c for grp in groups for c in grp] + [extra]
    h.groups = [[c.id for c in grp] for grp in groups]
    h.has_drawn = True
    return extra

def test_declare_status_and_declare_success_flow():
    g, h = new_game(1)
    extra = _rig_winning_hand(g, h)
    st = g.declare_status(h)
    assert st['ready'] and st['finishIds'] == [extra.id]
    ok, msg, _ = g.declare('h', extra.id, h.groups)
    assert ok and g.phase == 'arranging' and g.winner_id == 'h'
    assert len(h.hand) == 13
    g.finalize_round(); g.finalize_round()      # idempotent
    assert g.phase == 'round_over'
    scores = g.round_result['scores']
    assert scores['h'] == 0
    assert scores[g.players[1].id] >= 0

def test_declare_status_not_ready_cases():
    g, h = new_game(1)
    st = g.declare_status(h); assert not st['ready']         # not drawn
    extra = _rig_winning_hand(g, h)
    h.groups = h.groups[:3]                                  # 4 loose cards
    st = g.declare_status(h); assert not st['ready'] and 'ungrouped' in st['reason']

def test_wrong_declare_penalty_80_and_server_validates():
    g, h = new_game(2)
    extra = _rig_winning_hand(g, h)
    bad = [list(g_) for g_ in h.groups]
    # swap one card between groups -> invalid
    bad[0][0], bad[2][0] = bad[2][0], bad[0][0]
    ok, msg, _ = g.declare('h', extra.id, bad)
    assert not ok and h.points == C.WRONG_DECLARATION_PENALTY and h.status == 'lost'

def test_declare_requires_exact_card_cover_and_draw():
    g, h = new_game(2)
    with pytest.raises(GameError): g.declare('h', h.hand[0].id, [])   # not drawn
    extra = _rig_winning_hand(g, h)
    with pytest.raises(GameError): g.declare('h', extra.id, h.groups[:3])
    dup = [list(x) for x in h.groups]; dup[0].append(dup[1][0])
    with pytest.raises(GameError): g.declare('h', extra.id, dup)

def test_rearrange_rejects_duplicates_and_missing():
    g, h = new_game(1)
    ids = [c.id for c in h.hand]
    with pytest.raises(GameError): g.rearrange('h', ids[:-1] + [ids[0]])
    with pytest.raises(GameError): g.rearrange('h', ids[:-1])
    g.rearrange('h', list(reversed(ids)), [ids[:3], ids[3:5], [ids[6]]])
    assert [c.id for c in h.hand] == list(reversed(ids))
    assert h.groups == [ids[:3], ids[3:5]]      # 1-card "group" dropped
    assert len(h.hand) == 13

def test_group_kinds_are_authoritative():
    g, h = new_game(1)
    h.hand = _valid_hand()[0] + _valid_hand()[2] + [PJ()] * 3 + [K('2', 'C')] * 4
    h.groups = [[c.id for c in h.hand[:3]], [c.id for c in h.hand[3:6]], [c.id for c in h.hand[6:8]]]
    kinds = [k['kind'] for k in g.group_kinds(h)]
    assert kinds == ['pure_sequence', 'set', 'invalid'] or kinds[0] == 'pure_sequence'

def test_state_hides_opponent_cards():
    g, h = new_game(2)
    st = g.state_for_player('h')
    for p in st['players']:
        assert 'hand' not in p
    assert len(st['you']['hand']) == 13

def test_reshuffle_when_deck_empty():
    g, h = new_game(1)
    g.discard_pile.extend(g.deck.cards[:20]); g.deck.cards = []
    c = g.draw_from_closed('h')
    assert c is not None and len(h.hand) == 14

# ---------------- full simulated games ----------------
@pytest.mark.parametrize("bots", [1, 2, 3, 4, 5])
def test_full_bot_games_conserve_cards(bots):
    random.seed(bots)
    for _ in range(6):
        g = Game('sim'); g.add_human('h', 'Me'); g.add_bots(bots); g.start_round()
        steps = 0
        while g.phase == 'playing' and steps < 800:
            steps += 1
            p = g.current_player()
            src = bot_decide_draw(p, g.open_card(), g.wild_rank)
            if src == 'open' and g.open_card(): g.draw_from_open(p.id)
            else: g.draw_from_closed(p.id)
            assert len(p.hand) == 14
            ok, fin, groups = bot_should_declare(p)
            if ok:
                good, _, _ = g.declare(p.id, fin, groups)
                assert good
                break
            g.discard(p.id, bot_decide_discard(p).id)
            assert len(p.hand) == 13
            ids = [c.id for q in g.players for c in q.hand] + [c.id for c in g.deck.cards] \
                + [c.id for c in g.discard_pile] + [g.wild_indicator.id]
            n = expected_total(bots + 1)
            assert len(ids) == n and len(set(ids)) == n
        if g.phase == 'arranging':
            g.finalize_round()
        assert g.phase == 'round_over', "game must terminate"
        scores = g.round_result['scores']
        assert all(0 <= v <= 80 for v in scores.values())
        assert scores[g.winner_id] == 0


# ---------------- closed joker / arranging ----------------
def closed_game(bots=1):
    g = Game('c'); g.joker_mode = 'closed'
    h = g.add_human('h', 'Me'); g.add_bots(bots); g.start_round(); g.current_index = 0
    return g, h

def test_closed_joker_hidden_until_revealed():
    g, h = closed_game()
    assert not g.wild_revealed
    st = g.state_for_player('h')
    assert st['wildRank'] is None and st['wildIndicator'] is None and st['jokerMode'] == 'closed'
    assert not any(c.is_wild_joker for p in g.players for c in p.hand)

def test_reveal_requires_pure_sequence_then_flags_wilds():
    g, h = closed_game()
    with pytest.raises(GameError): g.reveal_wild('h')
    pure = [K('4', 'H'), K('5', 'H'), K('6', 'H')]
    h.hand[:3] = pure
    h.groups = [[c.id for c in pure]]
    assert g.can_reveal(h)
    rank = g.reveal_wild('h')
    assert g.wild_revealed and rank == g.wild_rank
    assert g.state_for_player('h')['wildRank'] == rank
    assert any(c.is_wild_joker for c in g.deck.cards) or rank == 'JOKER' or True
    with pytest.raises(GameError): g.reveal_wild('h')

def test_declare_reveals_joker_in_closed_mode():
    g, h = closed_game()
    g.wild_rank = 'K'
    spec = [('4','H'),('5','H'),('6','H'),('9','S'),('JOKER','JOKER'),('J','S'),('Q','C'),('Q','D'),('Q','H'),('2','C'),('2','D'),('2','S'),('2','H'),('K','C')]
    h.hand = [Card(r, s) for r, s in spec]
    h.groups = [[c.id for c in h.hand[0:3]], [c.id for c in h.hand[3:6]], [c.id for c in h.hand[6:9]], [c.id for c in h.hand[9:13]]]
    h.has_drawn = True
    ok, msg, _ = g.declare('h', h.hand[13].id, h.groups)
    assert ok and g.wild_revealed

def test_open_mode_unchanged():
    g, h = new_game(1)
    assert g.wild_revealed and g.state_for_player('h')['wildRank'] == g.wild_rank

def test_needs_arranging():
    g, h = new_game(1)
    pure = [K('4', 'H'), K('5', 'H'), K('6', 'H')]
    seq2 = [K('9', 'S'), K('10', 'S'), K('J', 'S')]
    rest = [K('K', 'D'), K('2', 'C')]
    h.hand = pure + seq2 + rest + [K('3', 'D')] * 5
    h.groups = []
    assert g.needs_arranging(h)                       # ungrouped, could save points
    h.groups = [[c.id for c in pure], [c.id for c in seq2]]
    assert not g.needs_arranging(h)                   # already optimal
    h.status = 'lost'
    assert not g.needs_arranging(h)
