"""Card representation for 13-card Indian Rummy.

Every *physical* card gets an opaque, per-game unique id (``Deck`` assigns
them). Two 7♥ from two different decks therefore have different ids, and the
id reveals nothing about the card's face.
"""

import itertools

_manual_ids = itertools.count(1)

SUITS = ['H', 'D', 'C', 'S']  # Hearts, Diamonds, Clubs, Spades
RED_SUITS = {'H', 'D'}
RANK_ORDER = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']
RANK_VALUE = {r: i + 1 for i, r in enumerate(RANK_ORDER)}  # A=1 ... K=13

SUIT_SYMBOLS = {'H': '♥', 'D': '♦', 'C': '♣', 'S': '♠'}


class Card:
    """A single playing card. Printed jokers have rank == 'JOKER'."""

    __slots__ = ('id', 'rank', 'suit', 'deck_no', 'is_printed_joker', 'is_wild_joker')

    def __init__(self, rank, suit, deck_no=0, card_id=None):
        self.id = card_id or f'm{next(_manual_ids)}'   # Deck passes opaque ids
        self.rank = rank
        self.suit = suit
        self.deck_no = deck_no
        self.is_printed_joker = (rank == 'JOKER')
        self.is_wild_joker = False

    def set_wild(self, wild_rank):
        self.is_wild_joker = (not self.is_printed_joker and self.rank == wild_rank)

    @property
    def is_joker(self):
        return self.is_printed_joker or self.is_wild_joker

    @property
    def color(self):
        if self.is_printed_joker:
            return 'joker'
        return 'red' if self.suit in RED_SUITS else 'black'

    @property
    def symbol(self):
        return SUIT_SYMBOLS.get(self.suit, '★')

    @property
    def rank_value(self):
        return RANK_VALUE.get(self.rank, 0)

    def to_dict(self):
        return {
            'id': self.id, 'rank': self.rank, 'suit': self.suit,
            'isPrintedJoker': self.is_printed_joker, 'isWildJoker': self.is_wild_joker,
        }

    def __repr__(self):
        return 'PJOKER' if self.is_printed_joker else f'{self.rank}{self.suit}'
