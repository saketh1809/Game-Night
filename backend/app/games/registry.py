"""Game catalogue: metadata used by the lobby API and the engine classes."""
from .chess.engine import ChessEngine
from .ludo.engine import LudoEngine
from .rummy.engine import RummyEngine
from .snakes.engine import SnakesEngine
from .sudoku.engine import SudokuEngine
from .taboo.engine import TabooEngine

ENGINES = {
    'rummy': RummyEngine,
    'sudoku': SudokuEngine,
    'ludo': LudoEngine,
    'snakes': SnakesEngine,
    'taboo': TabooEngine,
    'chess': ChessEngine,
}

# modes: solo (one human + optional computer players, private), local (several
# humans on one device), online (room code / invite link).
CATALOG = {
    'rummy': {'title': '13-Card Rummy', 'players': [2, 6], 'modes': ['solo', 'online'],
              'leave': 'Leaving mid-round counts as a drop (20 or 40 points) and a computer player takes your seat from the next deal.'},
    'sudoku': {'title': 'Sudoku', 'players': [1, 8], 'modes': ['online'],
               'leave': 'Leaving a competitive game counts as giving up. In co-op the team keeps playing.'},
    'ludo': {'title': 'Ludo', 'players': [2, 4], 'modes': ['solo', 'local', 'online'],
             'leave': 'A computer player takes over your tokens for the rest of the game.'},
    'snakes': {'title': 'Snakes & Ladders', 'players': [2, 4], 'modes': ['solo', 'local', 'online'],
               'leave': 'A computer player takes over your token for the rest of the game.'},
    'taboo': {'title': 'Taboo', 'players': [2, 16], 'modes': ['online'],
              'leave': 'You are removed from your team. If a team becomes empty, the game ends.'},
    'chess': {'title': 'Chess', 'players': [2, 2], 'modes': ['solo', 'local', 'online'], 'spectators': True,
              'leave': 'Leaving counts as a resignation: your opponent wins.'},
}


def engine_for(game_type):
    cls = ENGINES.get(game_type)
    if not cls:
        raise ValueError('Unknown game')
    return cls
