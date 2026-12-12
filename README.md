# Game Night (plain HTML, CSS, JavaScript + Flask)

A real-time multiplayer game platform with six games: **13-Card Rummy, Sudoku, Ludo, Snakes & Ladders, Taboo-style Word Guess and Chess**. The React/TypeScript/Vite frontend has been rewritten as plain **HTML, CSS and JavaScript ES modules**. Flask serves it directly, with **no Node, npm or build step**. The Flask + Socket.IO backend runs every game engine on the server, so online play works across phones, tablets and computers.

| Layer | Stack |
|---|---|
| Frontend | Plain HTML (one Jinja template), one CSS file, vanilla JS ES modules. Vendored, no build: socket.io-client, morphdom (DOM diffing), canvas-confetti, Lucide icon paths |
| Backend | Flask, Flask-SocketIO, Flask-SQLAlchemy, Flask-Migrate, PostgreSQL (SQLite in dev), Redis (optional in dev) |
| Tests | Pytest (backend), Playwright scripts (optional, multi-browser end-to-end) |
| Deploy | Docker (single Python image), Docker Compose, Render Blueprint |

The games are free to play. There is no real-money play.

## New in this version (round 4)

- **Rummy**
  - **Sort** keeps every group you made and only orders the loose cards by suit (♥ ♠ ♦ ♣), then number. It never creates groups.
  - **Leave table** ends your game and takes you back to the Rummy page.
  - Bigger table with large wild joker, closed deck and open pile; computer players sit spread around the rail; round, deck count and joker type sit in the header.
  - Three table themes: Emerald, Royal Blue, Burgundy.
  - **Turn timer on/off** for both Play with Computer and Play with Friends (default on, 30 seconds).
  - When you win against the computer the result shows straight away. When someone else declares, every other human player gets **25 seconds** to group and arrange their cards (or taps "Done arranging").
- **Home**: richer background, bigger Game Night logo and header, no room-code box or stats strip, and a ✕ on every "Continue playing" card to remove it.
- **Settings are scoped**: the home screen shows only app-wide options (theme, animations, sound, reactions, turn notifications); each game's options appear only when you open settings inside that game.
- **Themes**: app themes are now System, Light and Dark; each game has at most three table/board themes, and Taboo has none.
- **Taboo**: word categories live in Settings → Gameplay (default: all categories mixed). The play screen shows only the word card (taboo words always visible), the timer, a volume button, and Wrong / Correct. Pass was removed.
- **Accounts**: optional username + password with **JWT** (HS256, 30-day tokens sent as `Authorization: Bearer`). Guests can still create or join any room with just a code and a name.
- **Profile**: choose a portrait or icon avatar. General statistics were removed.
- **Records stay inside each game**: Sudoku shows your best times on the Sudoku page only, and each game page shows your *multiplayer* record (played, won, best streak). Solo and pass-and-play games are not counted.
- **Clearer connection banner**: a "Reconnecting… / You are offline" banner at the top (your seat is kept), followed by a "Reconnected" toast.

## Earlier in round 3

- **Rummy table rebuilt in the Rummy Royale style** (ported from the reference project's CSS and markup, namespaced with `rr-` in `frontend/static/css/rummy.css`): oval wooden-rail felt table with round avatar seats and a turn-timer ring, wild-joker flip card, closed deck and open pile in a red-and-gold box, activity feed, a status pill with the countdown, a Draw → Arrange → Discard stepper, a live check strip (pure sequence, sequences, sets, invalid, points), the hand rack with green/red label bars under each group, `+ Add` and `×` on groups, a declare preview, a drop confirmation and an end-of-round summary with every player's cards. Phone portrait and landscape layouts included.
- Room lobbies (and the join screen) keep each game's themed background.
- Sudoku: "Resume" only appears once a puzzle has actually been started, and hints have a **20-second cooldown** (solo counts game time; online is enforced by the server).
- Pass & Play no longer asks for "Your name" separately: you just type the player names.

- **Chess**: full rules (castling, en passant, promotion, check, checkmate, stalemate, repetition, fifty-move rule, insufficient material). Play the computer (easy, medium or hard), pass and play on one device, or play online with optional clocks. Anyone who opens the room link after both seats are taken **watches the game live** as a spectator. Take-backs against the computer, draw offers, resign, flip board, drag or tap to move.
- **Game-style screens** with original generated background art (`scripts/make_backgrounds.py`):
  - Ludo: a patterned blue table, player plates in the four corners with the die inside the active player's plate, pin-shaped tokens.
  - Rummy: an oval green felt table with a wooden and gold rim on a red casino background, green and red labels under valid and invalid groups, glossy action buttons and a scorecard after each deal.
  - Taboo: a game-show layout with a round title, team score panels around an orange timer, a red-header word card, Wrong / Correct buttons.
- **Setup pages fill the screen**: game banner, large mode tiles and a two-column setup card, centred on any screen size.
- **Settings follow the game you are in**: inside Ludo you only see Ludo options.
- **"Are you sure you want to exit?"** before leaving any unfinished game (back button, menu, or the browser's back button).
- The home screen no longer shows a "Recently played" list.

## Also improved compared with the React version

The layout, themes and flows are the same, with these additions:

- **More animation and feedback**:
  - Snakes & Ladders tokens hop square by square, slide up ladders and down snakes.
  - Ludo tokens step along the track, with bursts on captures and on reaching home.
  - Rummy cards deal in. You can drag and drop them with a floating card that follows your finger or mouse.
  - Sudoku shows a wave when a row, column or box is completed, and shakes on a mistake.
  - Taboo cards swipe away.
  - Game cards tilt on the home page, buttons ripple, and dialogs and pages animate in and out. Confetti plays on wins.
- **Keyboard shortcuts**:
  - **Space** rolls the dice in Ludo and Snakes, and **1–4** moves a Ludo token.
  - In Rummy: **D** draws, **O** takes from the open pile, **S** sorts, **G** groups and **Esc** clears the selection.
  - Sudoku has full arrow-key, number, notes, undo/redo and hint shortcuts.
  - Taboo: arrow keys for Wrong, Pass and Correct.
  - Chess: **F** flips the board, **Esc** cancels a selection.
  - The rules dialog lists every shortcut.
- **"Your turn!" banner**, plus a sound and a vibration where the device supports it.
- **Offline / PWA**: a service worker (enabled in production) precaches the app, so solo Sudoku and Quick Words work offline. An update banner appears when a new version is deployed.
- Reduced-motion and left-handed settings are respected throughout.

## Layout

```
backend/            Flask app, Socket.IO handlers, game engines, migrations, pytest suite
  app/frontend.py   serves the plain frontend (index.html, /static, /data, manifest, sw.js)
frontend/
  index.html        Jinja template (the single page)
  sw.js             service worker template
  static/css/app.css
  static/js/        main.js, core/ (dom, store, router), lib/, state/, components/, pages/, games/, vendor/
  static/icons, static/sounds, static/offline.html
shared/             sudoku_bank.json, taboo_words.json (served at /data/...)
tests/e2e/          optional Playwright browser scripts
docs/  scripts/     API/rules docs and the data/asset generators
```

## Run it locally

### Option A: Windows (no virtual environment needed)

Requirements: Python 3.12 from python.org (the `py` launcher). Open PowerShell in the project folder:

```powershell
cd backend
py -3.12 -m pip install -r requirements-dev.txt
$env:APP_ENV="development"; $env:SECRET_KEY="dev-secret"
py -3.12 -m flask --app wsgi db upgrade          # creates/updates the database tables (run again after updating)
py -3.12 -m flask --app wsgi run --host 0.0.0.0 --port 8000
```

In Command Prompt use `set APP_ENV=development` and `set SECRET_KEY=dev-secret` instead of the `$env:` line.

Open http://localhost:8000. To play across devices on your Wi-Fi, open `http://<your-computer's-LAN-IP>:8000` on a phone (allow Python through Windows Firewall when asked) and share the room code or invite link.

### Option A2: macOS / Linux

```bash
cd backend
python3 -m venv .venv && . .venv/bin/activate      # optional
pip install -r requirements-dev.txt
export APP_ENV=development SECRET_KEY=dev-secret
flask --app wsgi db upgrade
python -m flask --app wsgi run --host 0.0.0.0 --port 8000
```

Postgres and Redis are optional. Without them the app uses SQLite and keeps rooms in memory.

The frontend is plain files. Edit anything in `frontend/` and refresh the browser; there is nothing to compile. Asset URLs carry a content fingerprint, so browsers pick up changes after a deploy. To regenerate the background art: `py -3.12 scripts/make_backgrounds.py`.

The service worker is only registered when `APP_ENV=production`. To try it in development, add `?sw=1` to the URL.

### Option B: Docker (closest to production)

```bash
docker compose up --build        # app + Postgres + Redis on http://localhost:8000
```

## Tests

```bash
cd backend && py -3.12 -m pytest -q    # 144 passed, 1 skipped (engines incl. chess perft, rooms, spectators, API, Redis recovery)
```

Optional browser tests (they need Node 18+ only for the test runner, not for the app). Start the app on :8000 first, then:

```bash
cd tests/e2e
npm init -y >/dev/null && npm i playwright && npx playwright install chromium
node smoke.mjs      # every page loads with no console errors
node play.mjs       # plays every game, including 2–3 browser online rooms and a phone
node ui.mjs         # settings, themes, profile, rules, results, menus
node mobile.mjs     # phone portrait/landscape screenshots
node chess.mjs      # chess vs computer, exit confirmation, online game with a spectator
```

## Deploy to Render

1. Push this folder to a GitHub repository.
2. In Render, choose **New > Blueprint** and select the repository. `render.yaml` creates:
   - `game-night`: a Docker web service that serves the site, API and Socket.IO on one origin, with a `/healthz` health check.
   - `game-night-db`: Render Postgres. `DATABASE_URL` is wired automatically.
   - `game-night-kv`: Render Key Value (Redis-compatible), internal only, `noeviction`. `REDIS_URL` is wired automatically.
   - `SECRET_KEY`, generated by Render.
3. The first deploy builds the image, runs migrations on start and goes live at `https://game-night-xxxx.onrender.com`.

**Free-tier caveats** (current Render policy, so check their pricing page):
- Free web services sleep after about 15 minutes idle. The first visit after that takes 30–60 s, and any live games in memory are restored from Key Value.
- Free Key Value has no disk persistence.
- Free Postgres expires after a limited period.

For a party you are hosting, a Starter web service is the practical minimum.

**Scaling note:** live game state is owned by one process (`numInstances: 1`, one gunicorn worker with 100 threads). That handles many concurrent rooms. Horizontal scaling would need sticky sessions plus a shared room authority, and that is not implemented (see *Known limitations*).

## Environment variables

See `.env.example`. All of them are server-side, and no secrets are sent to the browser. In production the app refuses to start with the default `SECRET_KEY`. `FRONTEND_DIR` and `SHARED_DIR` default to `../frontend` and `../shared` relative to `backend/`, so set them only if you move those folders.

## Platform features

- **Dashboard**:
  - Game cards with player counts and modes.
  - "Continue" for live rooms and saved solo Sudoku.
  - ✕ to remove a continue card. Records appear inside each game's page instead.
- **Per-game lobby**:
  - Solo / vs computer, local (pass-and-play) and online.
  - Game settings and a rules sheet.
- **Rooms**:
  - 6-character codes and invite links.
  - Ready-up, host controls and host migration.
  - Reconnect on reload or network change, and switching between phone and desktop.
  - Rematch and return to lobby.
- **Reliable play**:
  - Server-authoritative engines for every game.
  - Per-player views, so private data never leaves the server unless that player may see it.
  - Action ids give at-most-once actions; state versions keep clients in order.
  - Server timestamps for timers.
- **Recovery**: room snapshots are written to Redis (HMAC-signed), so a server restart restores live games.
- **Accounts**: you start as an anonymous guest (HttpOnly session cookie). You can register a username and password; the server returns a JWT that the client sends as `Authorization: Bearer` (needs PyJWT, already in requirements.txt).
- **Personalisation**:
  - System, Light and Dark app themes, plus up to three table/board themes per game.
  - Portrait and icon avatars.
  - Sound, haptics, reduced motion and left-handed layout.
- **Reactions**: emoji reactions with server-side cooldowns.
- **PWA**:
  - Installable, with an update prompt.
  - Solo Sudoku and Quick Words work fully offline.
  - API and socket traffic is never cached.

## Known limitations

- **Single authority.** One process owns live games. Redis snapshots survive restarts, but not multiple replicas.
- **Spectators in Chess only.** In the other games, new players cannot join a game that is already in progress; they wait for the next one.
- **Competitive Sudoku cheating.** Entries are checked by the server, so a player could probe values by trial and error. Only the mistakes limit restrains this.
- **Unverified solo results.** Offline solo Sudoku results are reported by the client. They count toward personal stats only, never toward shared results.
- **Ludo blockades.** Ludo does not implement blockades (two tokens forming a wall). This follows the common casual/online ruleset.
- **No background music.** Sound effects are synthesised originals (`scripts/make_assets.py`); there are no music tracks.
- **Taboo words are English only.** The 240 Taboo cards are original but small. Expanding them means editing `scripts/taboo_source.txt` and rerunning the generator.
- **Bots are heuristic.** The Rummy computer players are reasonable but not expert. Ludo bots follow a fixed priority: capture, finish, leave the yard, escape danger, safe square, then advance the furthest token.
- **Simple accounts.** There is no password reset or email verification, because no email service is configured.

## Documentation

- [docs/ANALYSIS.md](docs/ANALYSIS.md): analysis of v13, the bugs found and fixed, and the migration plan.
- [docs/API.md](docs/API.md): REST endpoints and the Socket.IO protocol.
- [docs/RULES.md](docs/RULES.md): the exact rules each engine implements, with references.
