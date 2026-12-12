# Rules implemented

This file describes exactly what each engine enforces. The in-app rule sheets (`frontend/src/content/rules.tsx`) say the same thing in player-friendly language. The rules are written from the references listed at the end of each section. No proprietary text, artwork or card lists were copied.

---

## 13-Card Rummy (Indian Rummy, points variant)

**Players:** 2–6. Seats can be filled by computer players. Modes are vs computer or online.

**Deck** (`RummyConfig.DECKS_BY_PLAYERS`):

| Players | Decks | Printed jokers | Total cards |
|---|---|---|---|
| 2 | 1 | 1 | 53 |
| 3–6 | 2 | 2 | 106 |

**Setup**
- Each player gets 13 cards.
- The next card is the **wild-joker indicator**. It is placed face up and is reserved, so it never re-enters play. Every card of that rank is wild. If the indicator is a printed joker, **Aces** are wild.
- The next card starts the open pile; the rest form the closed deck.
- Card conservation is checked in tests: hands + closed deck + open pile + indicator = total.

**Turn**
1. Draw one card from the closed deck or the open pile, going from 13 to 14 cards.
2. Discard one card (back to 13), or declare.
- You cannot draw twice, and you cannot discard before drawing.
- When the closed deck runs out, the open pile except its top card is reshuffled into a new closed deck.

**Melds**
- *Pure sequence:* 3+ consecutive cards of one suit with no joker substitution. A wild card used as its own natural card is still pure. Ace can be low (A-2-3) or high (Q-K-A); there is no wrap-around (K-A-2 is invalid).
- *Impure sequence:* a sequence using printed or wild jokers as substitutes.
- *Set:* 3 or 4 cards of the same rank in **different** suits, jokers allowed. Duplicate suits are not allowed, and a set has at most 4 cards.

**Valid declaration**
- All 13 remaining cards are in melds, with at least **two sequences**, at least one of them **pure**.
- One card is set aside as the finishing discard.

**Scoring** (the lower score is better)
- A valid declarer scores 0.
- Everyone else counts their unmatched cards:
  - Face cards and Aces count 10; number cards count their face value; jokers count 0.
  - With no pure sequence, the whole hand counts. Otherwise the server finds the arrangement of valid sequences and sets that leaves the fewest points, and counts only the cards left over.
  - The total is capped at **80**.
- Before scoring, others get a short arranging window (10 s) to group their hands.
- *Wrong declaration:* 80 points. The player is out for the deal and their cards go under the open pile.
- *Drop:* 20 before your first draw (first drop), 40 later (middle drop). You can only drop at the start of your turn.
- *Leaving mid-deal* counts as a drop. A computer player takes the seat from the next deal.

**Options**
- **Open joker** (default): the wild rank is shown from the start.
- **Closed joker:** the wild rank is hidden until a player who holds a pure sequence reveals it, or someone declares.
- 30-second turn timer (online). When it runs out the server auto-plays the turn. After 2 consecutive timeouts the player is automatically dropped.

References: [Wikipedia, "Indian rummy"](https://en.wikipedia.org/wiki/Indian_rummy); [pagat.com, "Indian Rummy"](https://www.pagat.com/rummy/indian.html).

---

## Sudoku

- Standard 9×9 grid. Each row, column and 3×3 box contains 1–9 once. Every puzzle has exactly **one** solution, verified by a solution counter.
- **Difficulty** is rated by the hardest technique a logical solver needs, not by the number of givens:

| Level | Hardest technique required |
|---|---|
| Easy | Hidden singles |
| Medium | Naked singles |
| Hard | Locked candidates (pointing / claiming) |
| Expert | Naked/hidden pairs and triples |
| Master | X-Wing, XY-Wing, Swordfish, XYZ-Wing |
| Grandmaster | Beyond these (needs chains or trial) |

- `shared/sudoku_bank.json` holds 150 rated puzzles per level. Each game applies a random validity-preserving transform (digit relabel, row/column swaps within bands, band/stack swaps, transpose), so puzzles do not repeat recognisably.
- **Tools:**
  - pencil notes; undo/redo (solo);
  - remaining-count per digit;
  - hints (default 3, configurable 0–10), which explain the technique;
  - an optional mistakes limit (0 = unlimited).
- **Competitive:** everyone gets the same puzzle on their own board. Opponents see only your progress percentage. By default the first to finish wins; you can instead let everyone finish and rank by time.
- **Co-op:** one shared board. Selecting a cell locks it for 4 s so two players do not collide.
- Online entries are checked by the server, which never sends the solution before the game ends.

Reference: [Wikipedia, "Sudoku solving algorithms"](https://en.wikipedia.org/wiki/Sudoku_solving_algorithms). Technique names follow common usage, e.g. [SudokuWiki strategy list](https://www.sudokuwiki.org/Strategy_Families).

---

## Ludo

**Players and track**
- 2–4 players, each with 4 tokens. Modes: vs computer, local pass-and-play, online.
- The track has 52 squares; each colour starts on its own square (0/13/26/39).
- A token needs exactly **56 steps** to get home: 51 on the track, 5 in its home column, then home. You need an exact roll to finish.

**Moving**
- Leaving the yard needs a **6** (option: 1 or 6).
- Landing on an opponent on an unsafe square **captures** it; the token goes back to its yard.
- **Safe squares** are the four start squares plus the four star squares (8/21/34/47, can be turned off). Tokens are never captured there.
- If only one move is legal it is played automatically (option).

**Bonus rolls**
- You roll again after a 6, a capture (option) or getting a token home (option).
- Three 6s in a row forfeits the turn (option).

**End:** the first player with all four tokens home wins; the remaining order is ranked.

**Timer:** 20 s per turn online. When it runs out the server rolls and moves for you.

**Not implemented:** blockades (two tokens on one square forming a wall). This matches the common casual/online ruleset.

Reference: [Wikipedia, "Ludo"](https://en.wikipedia.org/wiki/Ludo).

---

## Snakes & Ladders

**Board:** 100 squares, numbered boustrophedon (direction alternates by row).
- Ladders: 3→22, 8→30, 20→41, 28→55, 36→57, 50→69, 63→81, 71→92.
- Snakes: 27→7, 39→18, 47→26, 62→43, 74→53, 88→67, 95→75, 99→78.

**Moving**
- Everyone starts off the board (square 0).
- Roll one die and move. Landing on a ladder's foot climbs it; landing on a snake's head slides down it.
- **Exact finish** (default): a roll that would pass 100 leaves you where you are. With the option off, you stop at 100.
- **6 gives another roll** (default), at most two bonus rolls in a row.

**End:** the first to reach 100 wins. Option: keep playing to rank everyone.

**Timer:** 20 s per turn online. When it runs out the server rolls for you.

Reference: [Wikipedia, "Snakes and ladders"](https://en.wikipedia.org/wiki/Snakes_and_ladders). The snake and ladder positions are this project's own layout.

---

## Word Guess (Taboo-style)

**Teams**
- Online: two teams, 4+ players.
- Local party: one device is passed around.
- Quick Words: a solo/party card flipper that works offline.

**Turns**
- The clue giver describes the word without saying it or any of the listed forbidden words, and without rhymes, "sounds like" or spelling it out.
- Their team guesses.
- Turn length is 30/60/90/120 s (default 60). Rounds: 1–10 (default 3); every team gives clues once per round.

**Scoring**
- **Correct:** +1.
- **Skip:** 0, or −1 with the skip penalty option. You can limit skips per turn.
- **Taboo buzz:** −1. The opposing team presses it when the giver says a forbidden word.

**Secrecy**
- The server shows the card only to the clue giver and, by default, the opposing team (so they can police it). It is never shown to the guessing teammates.
- The deck order stays on the server.

**Words:** `shared/taboo_words.json` has 240 original cards in 10 categories, written for this project. The source list is `scripts/taboo_source.txt`.

Reference for the genre: [Wikipedia, "Taboo (game)"](https://en.wikipedia.org/wiki/Taboo_(game)). Taboo is a trademark of Hasbro; this project only uses the general party-game mechanic, with its own words and design.
