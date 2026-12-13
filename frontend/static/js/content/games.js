export const GAMES = [
  {
    id: 'rummy', title: '13-Card Rummy', tagline: 'Meld, discard, declare.',
    description: 'Classic Indian Rummy with printed and wild jokers, smart computer opponents and private tables for up to six.',
    players: '2–6 players', hue: '#10b981', solo: true, multiplayer: true,
    modes: [
      { id: 'solo', label: 'Play with Computer', hint: '1–5 computer opponents' },
      { id: 'online', label: 'Play with Friends', hint: 'Create or join a private table' },
    ],
  },
  {
    id: 'sudoku', title: 'Sudoku', tagline: 'Six levels, one solution.',
    description: 'Hand-rated puzzles from Easy to Grandmaster with notes, hints and undo. Race friends or solve together.',
    players: '1–8 players', hue: '#6366f1', solo: true, multiplayer: true,
    modes: [
      { id: 'offline', label: 'Play Solo', hint: 'Works offline' },
      { id: 'online', label: 'Multiplayer', hint: 'Race or co-op in a private room' },
    ],
  },
  {
    id: 'ludo', title: 'Ludo', tagline: 'Roll a six to get going.',
    description: 'Four tokens, safe stars and captures. Play the computer, pass one device around, or go online.',
    players: '2–4 players', hue: '#f59e0b', solo: true, multiplayer: true,
    modes: [
      { id: 'solo', label: 'Play with Computer', hint: '1–3 computer players' },
      { id: 'local', label: 'Pass & Play', hint: 'Several players on this device' },
      { id: 'online', label: 'Play Online', hint: 'Private room with friends' },
    ],
  },
  {
    id: 'snakes', title: 'Snakes & Ladders', tagline: 'Climb high, slide low.',
    description: 'The 100-square race with animated ladders and snakes, server-rolled dice and optional exact finish.',
    players: '2–4 players', hue: '#ef4444', solo: true, multiplayer: true,
    modes: [
      { id: 'solo', label: 'Play with Computer', hint: '1–3 computer players' },
      { id: 'local', label: 'Pass & Play', hint: 'Several players on this device' },
      { id: 'online', label: 'Play Online', hint: 'Private room with friends' },
    ],
  },
  {
    id: 'taboo', title: 'Taboo', tagline: 'Say it without saying it.',
    description: 'Describe the word without the forbidden ones. Quick word cards, party mode, or online teams.',
    players: '2–16 players', hue: '#ec4899', solo: true, multiplayer: true,
    modes: [
      { id: 'quick', label: 'Quick Words', hint: 'Correct / Pass with a timer · offline' },
      { id: 'party', label: 'Party Mode', hint: 'Teams on one device · offline' },
      { id: 'online', label: 'Online Teams', hint: 'Every player on their own phone' },
    ],
  },
  {
    id: 'chess', title: 'Chess', tagline: 'Checkmate in style.',
    description: 'Full chess rules with castling, en passant and promotion. Play the computer at three levels, pass the board around, or play a friend online while others watch with the room code.',
    players: '2 players + spectators', hue: '#a16207', solo: true, multiplayer: true,
    modes: [
      { id: 'solo', label: 'Play with Computer', hint: 'Easy, medium or hard' },
      { id: 'local', label: 'Pass & Play', hint: 'Two players on this device' },
      { id: 'online', label: 'Play Online', hint: 'Room code · friends can spectate' },
    ],
  },
]

export const MODE_ICON = { solo: 'bot', local: 'users', online: 'globe', offline: 'user', quick: 'zap', party: 'party-popper' }

export const GAME_BY_ID = Object.fromEntries(GAMES.map((g) => [g.id, g]))
