"""Rummy ruleset configuration (see docs/RULES.md#rummy).

Ruleset: 13-card Indian Rummy, points variant, as described by
Wikipedia "Indian Rummy" and pagat.com "Indian Rummy". Values are the common
online defaults; change them here, never in the engine.
"""


class RummyConfig:
    HAND_SIZE = 13
    MAX_HAND_SIZE = 14            # 13 cards, or 14 between a draw and a discard

    # Deck requirements by player count: (standard decks, printed jokers in total).
    # 2 players: one deck + 1 printed joker. 3-6 players: two decks + 2 printed jokers.
    DECKS_BY_PLAYERS = {2: (1, 1), 3: (2, 2), 4: (2, 2), 5: (2, 2), 6: (2, 2)}

    MAX_POINTS = 80
    FIRST_DROP_PENALTY = 20
    MIDDLE_DROP_PENALTY = 40
    WRONG_DECLARATION_PENALTY = 80

    CARD_POINTS = {
        'A': 10, 'K': 10, 'Q': 10, 'J': 10,
        '10': 10, '9': 9, '8': 8, '7': 7, '6': 6,
        '5': 5, '4': 4, '3': 3, '2': 2,
        'JOKER': 0,
    }

    # If the wild-joker indicator turns out to be a printed joker, Aces are wild.
    PRINTED_JOKER_INDICATOR_WILD_RANK = 'A'

    TURN_TIME_SECONDS = 30        # online rooms only; auto-play when it runs out
    BOT_MIN_DELAY = 0.9
    BOT_MAX_DELAY = 2.0
    ROUND_END_GRACE_SECONDS = 25  # others may rearrange after a valid declaration
    MAX_IDLE_TIMEOUTS = 2         # consecutive timeouts before an automatic drop
    MIN_PLAYERS = 2
    MAX_PLAYERS = 6

    @classmethod
    def decks_for(cls, players):
        return cls.DECKS_BY_PLAYERS.get(players, (2, 2))
