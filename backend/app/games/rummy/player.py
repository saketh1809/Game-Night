AVATAR_STYLES = [
    {'skin': '#f2c49b', 'hair': '#3b2a20', 'top': '#e74c3c', 'style': 'short'},
    {'skin': '#e8b48c', 'hair': '#1a1a1a', 'top': '#3498db', 'style': 'long'},
    {'skin': '#c68863', 'hair': '#2c1a0e', 'top': '#27ae60', 'style': 'bun'},
    {'skin': '#f5d0a9', 'hair': '#6b4226', 'top': '#9b59b6', 'style': 'cap'},
    {'skin': '#d9a066', 'hair': '#111111', 'top': '#f39c12', 'style': 'curly'},
    {'skin': '#8d5524', 'hair': '#0d0d0d', 'top': '#16a085', 'style': 'headband'},
]

BOT_NAMES = ['Rahul', 'Priya', 'Arjun', 'Sneha', 'Vikram']
BOT_PERSONALITIES = ['conservative', 'aggressive', 'smart', 'random', 'beginner']


class Player:
    def __init__(self, player_id, name, is_bot=False, personality=None, avatar_index=0):
        self.id = player_id
        self.name = name
        self.is_bot = is_bot
        self.personality = personality or 'beginner'
        self.avatar_index = avatar_index
        self.avatar = AVATAR_STYLES[avatar_index % len(AVATAR_STYLES)]
        self.hand = []          # list[Card]
        self.groups = []        # list[list[card_id]] - player's own arrangement
        self.points = 0
        self.status = 'active'  # active | dropped | declared | lost | won
        self.has_drawn = False
        self.turns_taken = 0    # completed turns this round (0 => a drop is a *first* drop)
        self.is_dealer = False

    def add_card(self, card):
        # Hard safety limit for a 13-card rummy hand: the only legal extra card
        # is the one drawn during a turn, so a hand can never exceed 14 cards.
        if len(self.hand) >= 14:
            return False
        self.hand.append(card)
        return True

    def remove_card(self, card_id):
        for i, c in enumerate(self.hand):
            if c.id == card_id:
                return self.hand.pop(i)
        return None

    def find_card(self, card_id):
        for c in self.hand:
            if c.id == card_id:
                return c
        return None

    def card_count(self):
        return len(self.hand)

    def to_public_dict(self):
        """Info visible to all players (no actual cards for opponents)."""
        return {
            'id': self.id,
            'name': self.name,
            'isBot': self.is_bot,
            'avatar': self.avatar_index,
            'cardCount': self.card_count(),
            'points': self.points,
            'status': self.status,
            'isDealer': self.is_dealer,
        }

    def to_private_dict(self):
        """Full info including own hand - sent only to this player."""
        d = self.to_public_dict()
        d['hand'] = [c.to_dict() for c in self.hand]
        d['hasDrawn'] = self.has_drawn
        d['groups'] = self.groups
        return d
