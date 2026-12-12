import random
from .hand_validator import best_effort_arrange, validate_declaration, classify_group


def _unmatched_cards(hand):
    """Cards not part of any decent group under a best-effort arrangement."""
    groups = best_effort_arrange(hand)
    matched_ids = set()
    for g in groups:
        if classify_group(g) != 'invalid':
            matched_ids.update(c.id for c in g)
    return [c for c in hand if c.id not in matched_ids]


def bot_decide_draw(player, open_card, wild_rank):
    """Return 'closed' or 'open'."""
    personality = player.personality
    if open_card is None:
        return 'closed'

    if personality == 'random':
        return random.choice(['closed', 'open'])

    # Would picking the open card directly help complete a group?
    hypothetical = player.hand + [open_card]
    unmatched_before = len(_unmatched_cards(player.hand))
    unmatched_after = len(_unmatched_cards(hypothetical)) - 1  # minus the extra card itself

    if personality in ('smart', 'aggressive'):
        if unmatched_after < unmatched_before or open_card.is_joker:
            return 'open'
        return 'closed'

    if personality == 'conservative':
        if open_card.is_joker:
            return 'open'
        return 'closed'

    # beginner
    return random.choices(['closed', 'open'], weights=[0.8, 0.2])[0]


def bot_decide_discard(player):
    """Return the Card to discard."""
    unmatched = _unmatched_cards(player.hand)
    pool = unmatched if unmatched else player.hand

    # Never discard jokers if avoidable
    non_joker_pool = [c for c in pool if not c.is_joker]
    if non_joker_pool:
        pool = non_joker_pool

    if player.personality == 'random':
        return random.choice(pool)

    # Discard the highest point-value unmatched card
    from .card import RANK_VALUE
    def points(c):
        if c.rank in ('K', 'Q', 'J', 'A', '10'):
            return 10
        try:
            return int(c.rank)
        except ValueError:
            return 0

    pool = sorted(pool, key=points, reverse=True)
    return pool[0]


def bot_should_declare(player):
    """Try removing each candidate 'finish' card and see if the rest forms
    a valid declaration. Returns (valid, finish_card_id, groups_by_id)."""
    candidates = _unmatched_cards(player.hand) or player.hand
    for finish in candidates:
        rest = [c for c in player.hand if c.id != finish.id]
        groups = best_effort_arrange(rest)
        valid, _, _ = validate_declaration(groups, hand_size=len(rest))
        if valid:
            return True, finish.id, [[c.id for c in g] for g in groups]
    return False, None, None


def bot_should_drop(player, turn_number):
    """Very cautious bots may take a first drop on a bad hand."""
    if player.personality != 'conservative':
        return False
    unmatched = _unmatched_cards(player.hand)
    return turn_number <= 1 and len(unmatched) >= 9
