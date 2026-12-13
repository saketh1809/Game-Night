const ex = (s) => `<div class="rule-ex">${s}</div>`
const h = (s) => `<h3>${s}</h3>`

export const RULES = {
  rummy: {
    title: '13-Card Indian Rummy',
    body: `${h('Goal')}
<p>Arrange all 13 cards into valid groups and <b>declare</b>. You need at least <b>two sequences</b>, and at least <b>one of them must be pure</b>.</p>
${h('Cards and decks')}
<p>2 players use one deck plus 1 printed joker; 3–6 players use two decks plus 2 printed jokers. Each player gets 13 cards. One card is turned up as the <b>wild joker indicator</b>: every card of that rank becomes a wild joker (if it is a printed joker, Aces are wild).</p>
${h('Your turn')}
<p>Draw one card from the closed deck or the open pile (you now hold 14), then discard one (back to 13). You cannot draw twice or discard before drawing.</p>
${h('Valid groups')}
<p><b>Pure sequence</b>: 3+ consecutive cards of one suit, no joker substituting.</p>
${ex('5♥ 6♥ 7♥ · Q♠ K♠ A♠ · A♦ 2♦ 3♦')}
<p>A wild-rank card used as its own natural card still counts as pure. K-A-2 does <b>not</b> wrap around.</p>
<p><b>Impure sequence</b>: a run that uses a printed or wild joker as a substitute.</p>
${ex('9♣ 🃏 J♣ · 4♦ 5♦ (wild 8) 7♦')}
<p><b>Set</b>: 3 or 4 cards of the same rank, all <b>different suits</b> (jokers may fill in).</p>
${ex('8♥ 8♠ 8♣ · Q♦ Q♣ 🃏 &nbsp; ✗ 8♥ 8♥ 8♣ (two hearts)')}
${h('Declaring')}
<p>After drawing, group your cards and tap <b>Declare</b>; the 14th card is your finishing discard. A wrong declaration costs <b>80 points</b>. After a valid declaration, the others get a few seconds to arrange their hands before scores lock.</p>
${h('Points (lower is better)')}
<p>A, K, Q, J, 10 = 10 points; number cards = face value; jokers = 0. Cards inside valid groups don’t count, but only if you have a pure sequence plus a second sequence; otherwise the whole hand counts. Maximum 80 per deal.</p>
${h('Dropping')}
<p>Before drawing you may <b>drop</b>: first drop (before your first turn) costs 20, a middle drop costs 40. Leaving a table mid-deal counts as a drop.</p>
${h('Closed joker')}
<p>In closed-joker tables the wild rank stays hidden until a player with a pure sequence reveals it, or someone declares.</p>
${h('Shortcuts')}
<p>Drag cards between groups (mouse or touch). Tap cards to select, then <b>Group</b>. Drop a single card on the open pile to discard it.</p>`,
  },
  sudoku: {
    title: 'Sudoku',
    body: `${h('Goal')}
<p>Fill the 9×9 grid so every <b>row</b>, <b>column</b> and <b>3×3 box</b> contains the numbers 1–9 exactly once. Every puzzle has exactly one solution.</p>
${h('Controls')}
<p>Tap a cell, then a number (or type 1–9 on a keyboard, arrows to move). <b>Notes</b> mode pencils in candidates (key N). <b>Erase</b> (Backspace), <b>Undo</b>/<b>Redo</b> (Ctrl+Z / Ctrl+Y) and <b>Hint</b> (H) are below the board. The small number above each key shows how many of that number are still to be placed.</p>
${h('Difficulty')}
<p>Levels are rated by the hardest technique you need, not by the number of blanks:</p>
${ex('Easy: hidden singles · Medium: naked singles · Hard: locked candidates · Expert: pairs/triples · Master: X-Wing, XY-Wing, Swordfish · Grandmaster: beyond these (chains)')}
${h('Multiplayer')}
<p><b>Race</b>: everyone gets the same puzzle on their own board; you see each other’s progress but not their numbers. Entries are checked by the server as you place them. First to finish wins. <b>Co-op</b>: one shared board; a cell someone is editing is briefly locked for others.</p>`,
  },
  ludo: {
    title: 'Ludo',
    body: `${h('Goal')}
<p>Move all four of your tokens around the board and into your home triangle before everyone else.</p>
${h('Turns')}
<p>Roll the die (or press Space), then move one token that can legally move (they glow). Roll a <b>6</b> to bring a token out of your yard (house rule option: 1 or 6). A 6 gives you another roll; <b>three 6s in a row</b> forfeits the turn.</p>
${h('Capturing and safety')}
<p>Land exactly on an opponent’s token to send it back to its yard and earn a bonus roll. Tokens on a <b>star</b> or any <b>start square</b> are safe.</p>
${h('Going home')}
<p>After one lap, tokens turn into their coloured home column. You need the <b>exact</b> number to reach home; reaching home also earns a bonus roll.</p>
${ex('Token 3 steps from home + roll 5 → cannot move that token.')}
<p>Variations (entry on 1 or 6, capture/home bonus, three-sixes rule, safe stars) are set in the room settings.</p>`,
  },
  snakes: {
    title: 'Snakes & Ladders',
    body: `${h('Goal')}
<p>Be the first to reach square <b>100</b>.</p>
${h('Turns')}
<p>Roll the die (or press Space) and move that many squares. Squares zig-zag: row 1 runs left→right, row 2 right→left, and so on.</p>
${h('Snakes and ladders')}
<p>Land at the <b>foot of a ladder</b> to climb to its top. Land on a <b>snake’s head</b> to slide down to its tail.</p>
${ex('On 25, roll 2 → 27 is a snake head → slide to 7.')}
${h('Options')}
<p><b>Exact finish</b> (default on): if your roll would take you past 100 you stay put. <b>Six again</b>: rolling a 6 gives another roll (at most two bonus rolls in a row).</p>
<p>In online games the server rolls every die; nobody can choose their number.</p>`,
  },
  taboo: {
    title: 'Taboo',
    body: `${h('Goal')}
<p>Get your team to guess the word on the card without saying the word itself or any of the forbidden words.</p>
${ex('VOLCANO — don’t say: lava, eruption, mountain, magma, ash')}
${h('Rules for the clue giver')}
<p>No forbidden words, no parts of them (“erupt”), no rhymes or “sounds like”, no spelling, no gestures pointing at objects in the room.</p>
${h('Scoring')}
<p><b>Correct</b> +1 · <b>Taboo</b> (a forbidden word was said) −1 · <b>Skip</b> 0 (or −1 if the skip penalty is on). Teams alternate; the clue giver rotates every turn.</p>
${h('Modes')}
<p><b>Quick Words</b>: press <b>Correct</b> (or Space) when your team guesses the word and <b>Pass</b> to skip it; both are counted. Turn on the timer for timed rounds of 30–120 seconds or any custom length. <b>Party Mode</b>: two teams pass one phone. <b>Online Teams</b>: everyone joins on their own device; only the clue giver and the other team (who watch for taboo words) can see the card. Talk in person or on any voice call.</p>`,
  },
  chess: {
    title: 'Chess',
    body: `${h('Goal')}
<p>Checkmate the other king: attack it so that it has no safe move. White moves first, then players alternate.</p>
${h('How pieces move')}
<p><b>King</b> one square any way · <b>Queen</b> any distance in a straight line or diagonal · <b>Rook</b> straight lines · <b>Bishop</b> diagonals · <b>Knight</b> an L-shape and can jump · <b>Pawn</b> one square forward (two from its start), captures diagonally.</p>
${h('Special moves')}
<p><b>Castling</b>: move the king two squares toward a rook that has not moved; the rook jumps over. Not allowed out of, through or into check. <b>En passant</b>: a pawn that just moved two squares can be captured as if it moved one. <b>Promotion</b>: a pawn reaching the last rank becomes a queen, rook, bishop or knight.</p>
${h('Draws')}
<p>Stalemate (no legal move, not in check), threefold repetition, the fifty-move rule, insufficient material, or an agreed draw. With a clock, running out of time loses (a draw if the opponent cannot possibly mate).</p>
${h('Playing here')}
<p>Tap a piece to see its legal moves, then tap a square, or drag the piece. <kbd>F</kbd> flips the board, <kbd>Esc</kbd> cancels a selection. Against the computer you can take back a move. Online, anyone who opens the room link after both seats are taken watches the game live.</p>`,
  },
}
