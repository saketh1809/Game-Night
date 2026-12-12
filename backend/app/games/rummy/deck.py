import secrets
from ..base import SecureRandom
from .card import Card, SUITS, RANK_ORDER


class Deck:
    """The closed (draw) pile. Built from ``num_decks`` standard 52-card decks
    plus ``printed_jokers`` printed jokers in total."""

    def __init__(self, num_decks=2, printed_jokers=2, rng=None):
        self.rng = rng or SecureRandom()
        self.cards = []
        used = set()

        def new_id():
            while True:
                cid = 'k' + secrets.token_hex(4)
                if cid not in used:
                    used.add(cid)
                    return cid

        for d in range(num_decks):
            for suit in SUITS:
                for rank in RANK_ORDER:
                    self.cards.append(Card(rank, suit, deck_no=d, card_id=new_id()))
        for j in range(printed_jokers):
            self.cards.append(Card('JOKER', 'JOKER', deck_no=j % max(1, num_decks), card_id=new_id()))
        self.total = len(self.cards)
        self.shuffle()

    def shuffle(self):
        self.rng.shuffle(self.cards)

    def draw_one(self):
        return self.cards.pop(0) if self.cards else None

    def __len__(self):
        return len(self.cards)

    def add_to_bottom(self, cards):
        self.cards.extend(cards)
