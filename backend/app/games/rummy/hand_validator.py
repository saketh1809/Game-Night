"""Authoritative 13-card Indian Rummy validation and scoring."""
from functools import lru_cache

RANKS = ['A','2','3','4','5','6','7','8','9','10','J','Q','K']
RANK_TO_VALUE = {r:i+1 for i,r in enumerate(RANKS)}


def _popcount(mask):
    """Number of set bits. int.bit_count() is Python 3.10+ only — this
    keeps the engine compatible with older interpreters (e.g. 3.8)."""
    return bin(mask).count('1')


def _is_printed(card):
    return bool(getattr(card, 'is_printed_joker', False))


def _is_wild(card):
    return bool(getattr(card, 'is_wild_joker', False))


def _sequence_orders(length):
    """All legal run windows. Ace may be low (A,2,3) or high (Q,K,A)."""
    orders = []
    for start in range(1, 14 - length + 1):
        orders.append(list(range(start, start + length)))
    if length >= 2:
        high = list(range(14 - length + 1, 14)) + [1]
        if high not in orders:
            orders.append(high)
    return orders


def _can_fill_sequence(cards, use_jokers=True):
    """Return True if cards can make one same-suit legal run.

    A wild-card rank may be used naturally in its own suit/value OR as a joker.
    Printed jokers can only substitute.
    """
    if len(cards) < 3:
        return False

    # Try each subset of wild-rank cards as natural cards. Printed jokers are
    # always substitutions. This is small (max 4 physical decks normally).
    wilds = [c for c in cards if _is_wild(c) and not _is_printed(c)]
    printed = [c for c in cards if _is_printed(c)]
    fixed = [c for c in cards if not _is_wild(c) and not _is_printed(c)]

    if not use_jokers and (wilds or printed):
        fixed = list(cards)
        wilds = []
        printed = []

    n = len(wilds)
    for mask in range(1 << n):
        natural = list(fixed)
        substitutions = len(printed)
        for i, c in enumerate(wilds):
            if mask & (1 << i):
                natural.append(c)
            else:
                substitutions += 1

        if not natural:
            continue
        suits = {c.suit for c in natural}
        if len(suits) != 1 or 'JOKER' in suits:
            continue
        vals = [c.rank_value for c in natural]
        if len(vals) != len(set(vals)):
            continue

        for order in _sequence_orders(len(cards)):
            order_set = set(order)
            if all(v in order_set for v in vals):
                missing = len(cards) - len(vals)
                if use_jokers and substitutions == missing:
                    return True
                if not use_jokers and missing == 0:
                    return True
    return False


def check_sequence(cards):
    """Return 'pure_sequence', 'sequence', or None.

    A selected wild-rank card is allowed to keep its original suit/value in a
    pure sequence (for example Q♥ K♥ A♥ when Q is the wild rank). If it is
    used as a replacement instead, the sequence is impure.
    """
    if len(cards) < 3:
        return None
    if _can_fill_sequence(cards, use_jokers=False):
        return 'pure_sequence'
    if _can_fill_sequence(cards, use_jokers=True):
        return 'sequence'
    return None


def check_set(cards):
    """Return 'set' or None. Wild-rank cards may also be natural members."""
    if len(cards) < 3 or len(cards) > 4:
        return None

    printed = [c for c in cards if _is_printed(c)]
    wilds = [c for c in cards if _is_wild(c) and not _is_printed(c)]
    fixed = [c for c in cards if not _is_wild(c) and not _is_printed(c)]

    # Each wild card can be natural or a substitute. Try natural subsets.
    for mask in range(1 << len(wilds)):
        natural = list(fixed)
        for i, c in enumerate(wilds):
            if mask & (1 << i):
                natural.append(c)
        if not natural:
            continue
        ranks = {c.rank for c in natural}
        suits = [c.suit for c in natural]
        if len(ranks) == 1 and len(suits) == len(set(suits)):
            return 'set'
    return None


def classify_group(cards):
    if len(cards) < 3:
        return 'invalid'
    return check_sequence(cards) or check_set(cards) or 'invalid'


def validate_declaration(groups, hand_size=13):
    all_cards = [c for g in groups for c in g]
    ids = [c.id for c in all_cards]
    if len(ids) != hand_size:
        return False, f"Declaration must use exactly {hand_size} cards.", {}
    if len(set(ids)) != len(ids):
        return False, "Duplicate cards found in your groups.", {}
    if any(len(g) == 0 for g in groups):
        return False, "Empty groups are not allowed.", {}

    classifications = []
    for i, g in enumerate(groups):
        kind = classify_group(g)
        classifications.append(kind)
        if kind == 'invalid':
            return False, f"Group {i + 1} is not a valid sequence or set.", {
                'groupIndex': i, 'classifications': classifications,
            }

    pure_count = classifications.count('pure_sequence')
    sequence_count = pure_count + classifications.count('sequence')
    if pure_count < 1:
        return False, "You need at least one Pure Sequence to declare.", {'classifications': classifications}
    if sequence_count < 2:
        return False, "You need at least two sequences (one must be pure) to declare.", {'classifications': classifications}
    return True, "Valid declaration!", {'classifications': classifications}


def _card_points(card, config_points=None):
    if _is_printed(card) or _is_wild(card):
        return 0
    if config_points:
        return config_points.get(card.rank, 0)
    return min(card.rank_value, 10)


def calculate_hand_points(hand, wild_rank=None, config_points=None, max_points=80):
    """Authoritative deadwood score.

    Indian-rummy rule used here: without at least one *pure* sequence the whole
    hand is counted (jokers are worth 0), capped at ``max_points``. If a pure
    sequence exists, every card that can be covered by valid sequences/sets is
    excluded and the minimum remaining deadwood is counted.
    """
    cards = list(hand)
    n = len(cards)
    if not cards:
        return 0
    values = [_card_points(c, config_points) for c in cards]
    full_count = min(sum(values), max_points)

    melds = []
    pure_masks = []
    for mask in range(1, 1 << n):
        if _popcount(mask) < 3:
            continue
        subset = [cards[i] for i in range(n) if mask & (1 << i)]
        kind = classify_group(subset)
        if kind != 'invalid':
            melds.append(mask)
            if kind == 'pure_sequence':
                pure_masks.append(mask)

    # No pure sequence means the entire hand counts, regardless of other sets.
    if not pure_masks:
        return full_count

    @lru_cache(maxsize=None)
    def min_deadwood(mask):
        if mask == 0:
            return 0
        bit = mask & -mask
        idx = bit.bit_length() - 1
        best = values[idx] + min_deadwood(mask ^ bit)
        for meld in melds:
            if meld & mask == meld:
                best = min(best, min_deadwood(mask ^ meld))
        return best

    all_mask = (1 << n) - 1
    best = full_count
    # Force at least one pure sequence to be part of the chosen arrangement.
    for pure in pure_masks:
        best = min(best, min_deadwood(all_mask ^ pure))
    return min(best, max_points)


def calculate_arranged_points(hand, groups_by_id=None, config_points=None, max_points=80):
    """Score the player's *current visible arrangement* for the live tracker.

    Mirrors the real declare rule: points only start counting down once the
    arrangement has at least one pure sequence AND a second sequence (pure or
    impure) -- matching validate_declaration exactly, so this number can never
    imply "ready" when an actual declare would still be rejected. Otherwise
    every non-joker card counts (a full-count hand).
    """
    cards = list(hand)
    by_id = {c.id: c for c in cards}
    used = set()
    valid_ids = set()
    pure_count = 0
    sequence_count = 0

    for ids in groups_by_id or []:
        if not isinstance(ids, list):
            continue
        clean = [cid for cid in ids if cid in by_id and cid not in used]
        if len(clean) < 3:
            continue
        used.update(clean)
        group = [by_id[cid] for cid in clean]
        kind = classify_group(group)
        if kind != 'invalid':
            valid_ids.update(clean)
            if kind == 'pure_sequence':
                pure_count += 1
                sequence_count += 1
            elif kind == 'sequence':
                sequence_count += 1

    if pure_count < 1 or sequence_count < 2:
        return min(sum(_card_points(c, config_points) for c in cards), max_points)

    total = sum(_card_points(c, config_points) for c in cards if c.id not in valid_ids)
    return min(total, max_points)

def best_effort_arrange(hand):
    """Fast greedy arrangement used for bot decisions and UI hints/previews.
    NOT authoritative (validate_declaration is) — this trades optimality for
    speed since it may run several times per bot turn."""
    remaining = list(hand)
    groups = []

    def take_suit_runs():
        by_suit = {}
        jokers = []
        for c in remaining:
            if _is_wild(c) or _is_printed(c):
                jokers.append(c)
            else:
                by_suit.setdefault(c.suit, []).append(c)

        used_ids = set()
        local_groups = []
        for cards in by_suit.values():
            cards_sorted = sorted(cards, key=lambda c: c.rank_value)
            i, n = 0, len(cards_sorted)
            while i < n:
                run = [cards_sorted[i]]
                j = i + 1
                while j < n and cards_sorted[j].rank_value == run[-1].rank_value + 1:
                    run.append(cards_sorted[j])
                    j += 1
                if len(run) >= 3:
                    local_groups.append(list(run))
                    used_ids.update(c.id for c in run)
                elif len(run) == 2 and jokers:
                    jk = jokers.pop()
                    local_groups.append(run + [jk])
                    used_ids.update(c.id for c in run)
                    used_ids.add(jk.id)
                i = j
        remaining[:] = [c for c in remaining if c.id not in used_ids]
        return local_groups

    def take_rank_sets():
        jokers = [c for c in remaining if _is_wild(c) or _is_printed(c)]
        by_rank = {}
        for c in remaining:
            if not (_is_wild(c) or _is_printed(c)):
                by_rank.setdefault(c.rank, []).append(c)

        used_ids = set()
        local_groups = []
        for cards in by_rank.values():
            seen_suits = set()
            chosen = []
            for c in cards:
                if c.suit not in seen_suits:
                    seen_suits.add(c.suit)
                    chosen.append(c)
            if len(chosen) >= 3:
                local_groups.append(chosen)
                used_ids.update(c.id for c in chosen)
            elif len(chosen) == 2 and jokers:
                jk = jokers.pop()
                local_groups.append(chosen + [jk])
                used_ids.update(c.id for c in chosen)
                used_ids.add(jk.id)
        remaining[:] = [c for c in remaining if c.id not in used_ids]
        return local_groups

    groups.extend(take_suit_runs())
    groups.extend(take_rank_sets())

    if remaining:
        groups.append(remaining)
    return groups
