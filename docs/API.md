# API and real-time protocol

All endpoints are same-origin. The REST API lives under `/api`, and Socket.IO lives at `/socket.io` (WebSocket transport).

**Responses.** JSON bodies are capped at 64 KB. Errors look like `{ "error": "message" }` and use the matching HTTP status. REST calls are rate-limited per client IP (token bucket) and return `429` when the limit is exceeded.

## Identity

1. `POST /api/session` creates a guest user if needed. The guest is stored in the HttpOnly, SameSite=Lax session cookie, which is `Secure` in production. The response is `{ user, socketToken }`.
2. The client connects Socket.IO with `auth: { token: socketToken }`.
   - The token is signed (itsdangerous), valid for 7 days, and kept in memory only, never in localStorage.
   - An invalid token makes the server refuse the connection with `unauthorized`.
3. Registering or logging in returns `{ user, socketToken, accessToken, tokenType: 'Bearer' }`.
   - `accessToken` is a JWT (HS256, signed with `SECRET_KEY`, 30 days, claims `sub`, `name`, `typ`, `iat`, `exp`). The browser keeps it in localStorage (`gn-token`) and sends `Authorization: Bearer <token>` on every REST call.
   - Accounts are identified only by the bearer token; the cookie only ever identifies guests. Logging out clears the token and the next call gets a new guest.
   - Tampered or expired tokens are ignored (the caller is treated as a guest).

## REST endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/healthz` | Liveness. Returns `{status, rooms}`; used by Docker and Render. |
| GET | `/api/health` | Readiness. Returns `{status, env, db, redis, rooms}`. |
| POST | `/api/session` | Get or create the session user. Returns `{user, socketToken}`. |
| PATCH | `/api/me` | `{displayName?, avatar?}` → `{user}` |
| POST | `/api/auth/register` | `{username, password, displayName?}`. Turns the current guest into an account and keeps their stats. Returns `accessToken` as well. |
| POST | `/api/auth/login` | `{username, password}` → `{user, socketToken, accessToken, tokenType}` |
| POST | `/api/auth/logout` | Clears the session; the next call gets a new guest. |
| GET/PUT | `/api/me/preferences` | Theme, sound, haptics, per-game themes and so on. These are the settings that sync across devices. |
| GET | `/api/me/stats` | Per-game **multiplayer** played, won and streaks, Sudoku personal bests, and recent matches. Only online rooms update these. |
| POST | `/api/me/solo-result` | `{gameType:'sudoku', difficulty, seconds, mistakes, hints}`. Records an offline solo result, stored as **unverified** and personal only. |
| GET/PUT/DELETE | `/api/me/saved/<game>` | Cloud copy of a solo save (Sudoku), so play can resume on another device. |
| GET | `/api/games` | Catalogue: titles, player ranges, modes, leave policy. |
| GET | `/api/rooms/mine` | Live rooms the user belongs to, for "Continue" on the dashboard. |
| GET | `/api/rooms/<code>` | Public preview of an **online** room: `{code, gameType, status, players, maxPlayers}`. |

## Socket.IO: client → server

Every event is acknowledged.
- Success: `{ ok: true, ... }`.
- Failure: `{ ok: false, error, code }`. The server also emits `game_error` with `{message, code}`. Codes are `invalid`, `auth` and `rate_limited`.
- Rate limit: a token bucket per socket.

| Event | Payload | Notes |
|---|---|---|
| `create_room` | `{gameType, mode: 'solo'\|'local'\|'online', settings?, bots?, localPlayers?: string[], name?, avatar?, autoStart?}` | Solo and local rooms start immediately. The ack carries `{room, state}`. A user can be in at most 5 rooms; creating another leaves the oldest. |
| `join_room` | `{code, name?, avatar?, spectate?}` | Rejoining your own seat works at any time (`rejoined: true`). New players can only join an online room in the lobby that is not full. In games that allow spectators (Chess), joining a running or full room, or passing `spectate: true`, joins as a spectator: the room summary has `spectating: true` and the member is listed under `spectators`. |
| `take_seat` | `{code}` | A spectator takes a free seat between games. |
| `leave_room` | `{code}` | In a running game the leave policy applies: you forfeit or are replaced by a bot (see `/api/games`). |
| `player_ready` | `{code, ready}` | |
| `update_settings` | `{code, settings?, bots?}` | Host only, lobby only. Settings are cleaned server-side by the engine. |
| `set_team` | `{code, team}` | Taboo teams, lobby only. |
| `start_game` | `{code}` | Host only. Fails with a readable `startBlocker` (for example "Everyone must be ready"). |
| `game_action` | `{code, action: {type, ...}, actionId?, seatId?, expectedVersion?}` | See the action list below. A repeated `actionId` returns the cached ack with `duplicate: true` and is **not** applied twice. `seatId` chooses which of your seats acts (local mode); the default is the seat whose turn it is. |
| `request_state_sync` | `{code}` | Full resync. The ack carries `{room, state}`. |
| `rematch_requested` | `{code, force?}` | The game restarts when all humans agree; the host can force it. |
| `return_to_lobby` | `{code}` | Host only, after the game ends. |
| `player_reaction` | `{code, reaction}` | `reaction` must be one of `thumbs_up, laugh, clap, fire, heart, wow, gg, well_played, nice_move`. Limit: 1 per 1.5 s and 5 per 10 s. |

### `game_action` types per game

| Game | Actions |
|---|---|
| Rummy | `draw {source:'closed'\|'open'}`, `discard {cardId}`, `rearrange {orderedIds, groups}`, `declare {finishCardId, groups}`, `drop`, `reveal_joker`, `finish_arranging`. `next_round` is host only. |
| Sudoku | `place {cell, value}`, `erase {cell}`, `note {cell, value}`, `select {cell}` (co-op cell lock, 4 s), `hint`, `give_up` |
| Ludo | `roll`, `move {token}` |
| Snakes & Ladders | `roll` |
| Taboo | `start_turn`, `correct`, `skip`, `taboo` (opposing team buzzes), `next_turn` |

## Socket.IO: server → client

| Event | Payload |
|---|---|
| `session` | `{rooms: string[]}`, sent on connect. The socket is already re-attached to these rooms. |
| `room_updated` | Room summary: `{code, gameType, mode, status, hostId, members[], settings, bots, localPlayers, minPlayers, maxPlayers, version, leavePolicy, you, canStart, startBlocker, ...}` |
| `game_state_updated` | **Per-player view**: `{gameType, version, status, seatId, controlledSeats, turn, results, serverNow, game}`. Sent only when that player's view changed. |
| `game_event` | `{name, payload, version}`. These are animation and feed hints such as `card_drawn`, `dice_rolled`, `token_moved` or `word_result`. Events with an audience go only to the allowed seats; for example, a closed-deck draw reveals the card to the drawer only. |
| `turn_changed` | `{seatId, deadline}` |
| `game_started`, `game_completed` | `{code, version}` and `{results, version}` |
| `player_joined`, `player_left`, `player_disconnected`, `player_reconnected` | `{id, name}` |
| `host_changed` | `{hostId, reason}` |
| `rematch_requested` | `{name, count, needed}` |
| `player_reaction` | `{id, seats, name, reaction, at}` |
| `room_closed` | `{code, reason}`, sent when an idle or finished room expires. |
| `game_error` | `{message, code}` |

### Ordering and recovery

- Every room change increments `version`. Clients ignore any state older than the version they already hold.
- After a reconnect, the server pushes the full current view; clients can also ask for it with `request_state_sync`.
- Timers are sent as absolute server deadlines (ms) together with `serverNow`, so clients correct for clock skew.

### What a client can never see

| Game | Hidden from other players |
|---|---|
| Rummy | Other hands. The closed-deck order. The face of another player's closed draw. The wild rank before it is revealed (closed-joker mode). |
| Sudoku | The solution, until the game is over. Opponents' entries in competitive mode (progress % only). |
| Taboo | The current card, unless you are the clue giver or on the opposing team. The deck order. |
| Ludo / Snakes | Nothing is secret. Dice are rolled on the server. |
