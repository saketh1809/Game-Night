# Analysis of Rummy Royale v13 and migration plan

## 1. What v13 was

| Area | v13 |
|---|---|
| Server | One Flask app (`app.py`) with Flask-SocketIO in `threading` mode and `cors_allowed_origins='*'`. |
| Game logic | `game/`: `card.py`, `deck.py`, `game_manager.py` (522 lines), `hand_validator.py`, `bot_ai.py`, `player.py`, `rooms.py` (in-memory rooms, spectators). |
| Client | Vanilla JS in `static/js/`: `app.js`, `game.js`, `ui.js`, `dragdrop.js`, `animations.js` (~2,000 lines) and one `templates/index.html`. |
| Persistence | None. Rooms, scores and players lived in process memory and were lost on every restart or deploy. |
| Identity | A socket id plus a name. There were no accounts, no reconnect tokens and no cross-device resume. |
| Tests | `tests/test_engine.py` (41 tests) and `tests/test_socket_api.py` (11 tests). |
| Deploy | `render.yaml` with a native Python runtime and a single gunicorn worker. |

The rules core was good and was kept: the hand validator (pure/impure sequences, sets, joker substitution, best-effort arrangement), scoring, drop penalties and the bot heuristics. The rest was rebuilt around a shared, game-agnostic platform.

## 2. Bugs and weaknesses found in v13, and their fixes

| # | Problem in v13 | Effect | Fix in this platform | Covered by |
|---|---|---|---|---|
| 1 | Always used **2 decks + 4 printed jokers** (`NUM_DECKS = 2`, `JOKERS_PER_DECK = 2`), whatever the player count. | Two-player games were played with 108 cards instead of a single deck. | `RummyConfig.DECKS_BY_PLAYERS`: 2 players use 1 deck + 1 joker (53 cards); 3–6 players use 2 decks + 2 jokers (106 cards). | `test_rummy_rules.py::test_deck_size_by_player_count`, `test_two_player_example_from_spec` |
| 2 | Card ids were a global counter (`c1`, `c2`, …). | Ids leaked deal order and let a client correlate cards. The counter was also process-global. | Every physical card gets an opaque random id (`k` + `token_hex`). Two identical faces from different decks stay distinct. | `test_every_physical_card_has_unique_opaque_id` |
| 3 | Shuffles used `random` (Mersenne Twister, predictable). | Deck order could in principle be predicted. | All shuffles, dice and bot choices use `SecureRandom` (OS CSPRNG, picklable for snapshots). | `base.py`, used by every engine |
| 4 | A **printed joker** turned up as the wild indicator made only "JOKER" wild. | Contradicts the usual rule (Aces become wild). | `PRINTED_JOKER_INDICATOR_WILD_RANK = 'A'`. | `test_printed_joker_indicator_makes_aces_wild` |
| 5 | Discard only checked `has_drawn`. | The server did not enforce the 13 → 14 → 13 invariant. | Discard requires exactly 14 cards; double draws and discard-before-draw are rejected. | `test_card_counts_13_14_13_and_no_double_draw` |
| 6 | A wrong declaration left the declarer's 14 cards in their hand (status `lost`). | 14 cards dropped out of circulation; long games ran out of cards. | The penalised hand goes under the open pile, so cards are conserved. | `test_wrong_declaration_removes_cards_but_conserves` |
| 7 | Exhausting the closed deck with ≤1 open card silently did nothing, and the draw then failed with a generic error. | The round could stall. | The discards (except the top card) are reshuffled into the closed deck. If there is still nothing to draw, the player gets a clear "take the open card" error instead of a stall. | `test_closed_deck_exhaustion_recycles_discards` |
| 8 | No card conservation check existed. | Duplication or loss bugs would have gone unnoticed. | `card_census()` / `check_conservation()` run in tests and in full bot-vs-bot rounds. | `test_engine_bots_play_full_round_with_conservation` |
| 9 | `SECRET_KEY` defaulted to `'rummy-dev-secret-key'` in production, and Socket.IO allowed `*` origins. | Forgeable sessions; any site could open sockets as a visitor. | Production refuses to start with a default key. Sockets accept same-origin plus an explicit allow-list only. | `create_app`, `test_socket_origin_checker_same_origin_and_allowlist` |
| 10 | No reconnect identity. | A page reload or mobile network switch meant losing the seat. | Guest identity lives in an HttpOnly session cookie, and the socket authenticates with a signed short-lived token. Seats survive reloads, new tabs and device switches. Host duties move to another player after a disconnect grace period, and a player who leaves mid-game is replaced by a bot. | `test_multiplayer.py`, Playwright "reload/reconnect" |
| 11 | All state was in memory. | Every deploy killed every game. | Debounced, HMAC-signed snapshots go to Redis and are restored on boot. | `test_api_and_recovery.py`, verified again with `docker compose restart app` |
| 12 | No idempotency or ordering. | A double-tap or retry could apply an action twice. | Per-member `actionId` dedupe cache plus a room `version` on every update. | `test_multiplayer.py` |

All v13 engine tests were ported (`tests/test_rummy_engine_v13.py`). Hard-coded 108-card totals were replaced by the per-player-count total.

## 3. Migration plan (as executed)

1. **Extract the engine.** v13 `game/*.py` moved to `backend/app/games/rummy/` unchanged where correct, with the fixes above. `RummyEngine` adapts `GameManager` to the shared `GameEngine` interface: `apply`, `tick`, `view_for`, `results` and `on_seat_left`.
2. **Generalise rooms.** v13 `rooms.py` became the game-agnostic `realtime/rooms.py`. It provides:
   - members vs seats, so local mode lets one device control several seats;
   - host and host migration, ready state, rematch;
   - a global 100 ms tick for timers and bots;
   - per-member view diffing.
3. **Add persistence.** Postgres holds users, preferences, matches, per-game stats, personal bests, achievements and saved solo games. Redis holds live room snapshots.
4. **Add the new games** as engines on the same interface: Sudoku (generator + technique rater + 900-puzzle bank), Ludo, Snakes & Ladders, and Taboo.
5. **Rewrite the client** in React + TypeScript:
   - one socket manager and Zustand stores;
   - a route per game and lazy-loaded game screens;
   - the v13 drag-and-drop grouping, re-implemented with pointer events (touch and mouse).
6. **Ship it** as one Docker image serving the PWA on the same origin, with Compose for local runs and a Render Blueprint for hosting.

## 4. Architecture in one picture

```
Browser (React PWA) ──HTTP /api──►  Flask REST ──► SQLAlchemy ──► PostgreSQL
        │                                    
        └──WebSocket /socket.io──► handlers.py ──► RoomManager ──► GameEngine (rummy|sudoku|ludo|snakes|taboo)
                                                    │   tick loop (bots, timers)
                                                    └── RedisStore (signed snapshots, restore on boot)
```

Each client only ever receives `view_for(seat)`, the projection of the state that this player is allowed to see:
- Rummy: opponents' hands are hidden.
- Sudoku: no solution is sent until the game ends.
- Taboo: the card is shown only to the clue giver and the opposing team.
