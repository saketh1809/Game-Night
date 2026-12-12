/** Online Taboo teams: each player on their own device. */
import { html, raw, on, cx } from '../core/dom.js'
import { icon } from '../icons.js'
import { btn, avatar } from '../components/ui.js'
import { reactionBubble } from '../components/gameParts.js'
import { TABOO_THEMES, tabooVars, categories, loadWords } from './tabooWords.js'
import { roundTitle, scorePanel, tabooCard, actionRow, teamBar, TEAM_COLORS as TC } from './tabooUi.js'
import { R, sendAction } from '../state/room.js'
import { S } from '../state/settings.js'
import { feedback } from '../lib/feedback.js'
import { invalidate } from '../core/store.js'

const st = { tick: null, flash: null, lastLeft: null }

export const TabooOnlineBoard = {
  reset() { clearInterval(st.tick); st.tick = null },
  onEvent(e) {
    if (e.name === 'word_result') {
      const r = e.payload.result
      feedback(r === 'correct' ? 'correct' : r === 'skip' ? 'skip' : 'invalid', r === 'taboo' ? 'invalid' : undefined)
      st.flash = { r, at: Date.now() }
      setTimeout(invalidate, 650)
    }
    if (e.name === 'turn_started') feedback('start')
    if (e.name === 'turn_ended') feedback('round_end', 'complete')
  },
  keydown(e) {
    const v = R().state?.game
    if (!v || v.phase !== 'playing') return
    if (v.role === 'giver') {
      if (e.key === 'ArrowRight') { sendAction({ type: 'correct' }); return true }
      if (e.key === 'ArrowLeft') { sendAction({ type: 'taboo' }); return true }
    }
    if (e.key === 'ArrowLeft' && v.card) { sendAction({ type: 'taboo' }); return true }
  },
  render(env) {
    st.tick ??= setInterval(() => { if (R().state?.gameType === 'taboo' && R().state.game?.deadline) invalidate() }, 250)
    loadWords().catch(() => {})
    const v = env.game
    const theme = TABOO_THEMES['Party Neon']
    const offset = Date.now() - env.serverNow
    const left = v.deadline ? Math.max(0, Math.ceil((v.deadline + offset - Date.now()) / 1000)) : null
    if (left !== st.lastLeft) { if (left !== null && left <= 5 && left > 0) feedback('countdown'); st.lastLeft = left }
    const giver = v.seats.find((s) => s.id === v.giver)
    const turnTeam = v.teams[v.teamTurn]
    const flash = st.flash && Date.now() - st.flash.at < 600 ? st.flash.r : null
    const correct = v.turnLog.filter((l) => l.result === 'correct').length
    const skipsLeft = v.settings.maxSkips ? Math.max(0, v.settings.maxSkips - v.skipsUsed) : null
    const panel = scorePanel({
      teams: v.teams.map((t, i) => ({ name: `${t.name}${v.myTeam === i ? ' (you)' : ''}`, score: t.score,
        sub: i === v.teamTurn && v.phase === 'playing' ? html`${raw(icon('check', 14))} ${correct}${skipsLeft !== null ? html` · ${raw(icon('skip-forward', 13))}${skipsLeft}` : ''}` : html`${raw(icon('users', 13))} ${t.members.length}`,
        subTitle: i === v.teamTurn ? 'Correct this turn' : 'Players' })),
      active: v.finished ? null : v.teamTurn, left, total: v.settings.duration, label: `${v.settings.duration}s`,
    })
    const catName = (id) => categories().find((c) => c.id === id)?.name ?? id
    let body = ''
    if (v.phase === 'ready') {
      body = html`<div class="tb-ready pop-in"><div class="tb-ready-card" style="--tc:${TC[v.teamTurn]}">
        ${v.role === 'giver' ? html`<p class="tb-ready-eyebrow">${raw(icon('mic', 18))} You're the clue giver</p>
          <h3 class="tb-ready-team">Describe the word!</h3>
          <p class="tb-ready-text">Don't say the word or any forbidden word. ${v.settings.duration} seconds on the clock.</p>
          <button class="tb-btn is-pass tb-big glow" data-click="tbo.act" data-v='"start_turn"'>${raw(icon('play', 20))}<span>Start my turn</span></button>`
        : html`<p class="tb-ready-eyebrow">${raw(icon('hourglass', 18))} Get ready</p>
          <h3 class="tb-ready-team">${giver?.name ?? 'The clue giver'} is about to start<span class="dots"><i></i><i></i><i></i></span></h3>
          <p class="tb-ready-text">${v.role === 'guesser' ? 'You are guessing this turn.' : `${turnTeam?.name} is guessing. Watch for forbidden words!`}</p>`}
      </div></div>`
    } else if (v.phase === 'playing') {
      body = v.card ? html`
          <p class="tb-role">${v.role === 'giver' ? html`${raw(icon('mic', 16))} Describe it!` : html`${raw(icon('eye', 16))} Watch for taboo words`}</p>
          ${tabooCard({ word: v.card.word, taboo: v.card.taboo, flash, key: `oc-${v.card.word}` })}
          ${v.role === 'giver' ? actionRow({ wrong: { name: 'tbo.act', v: 'taboo' }, correct: { name: 'tbo.act', v: 'correct' } })
            : actionRow({ wrong: { name: 'tbo.act', v: 'taboo' }, labels: { wrong: 'Buzz: Taboo!' } })}`
        : html`<div class="tb-ready pop-in"><div class="tb-ready-card" style="--tc:${TC[v.teamTurn]}">
            <span class="wiggle">${raw(icon('ear', 48))}</span>
            <h3 class="tb-ready-team">${v.role === 'guesser' ? 'Guess the word!' : `${turnTeam?.name} is guessing`}</h3>
            <p class="tb-ready-text">${giver?.name} is giving clues. Shout your guesses out loud or on your call.</p>
            <p class="tb-ready-text">Correct this turn: <b class="score-pop" data-key="ct-${correct}">${correct}</b></p></div></div>`
    } else {
      body = html`<div class="tb-sheet stack-3 pop-in">
        <h3 class="tb-sheet-title">Turn over: ${turnTeam?.name}</h3>
        <ul class="tb-log">${v.turnLog.length === 0 ? html`<li class="muted">No words this turn.</li>` : ''}${v.turnLog.map((l, i) => html`<li class="slide-in" style="--i:${i}"><span>${l.word}</span><span class="${cx('tb-res', `is-${l.result}`)}">${l.result === 'taboo' ? 'wrong' : l.result === 'skip' ? 'pass' : 'correct'}</span></li>`)}</ul>
        ${v.phase === 'turn_over' ? html`<button class="tb-btn is-correct tb-big" data-click="tbo.act" data-v='"next_turn"'><span>Next turn</span>${raw(icon('arrow-right', 20))}</button>` : ''}
      </div>`
    }
    return html`<div class="taboo-page tb2 taboo-online" style="${tabooVars(theme)}">
      <div class="tb-main safe-pad">
        ${roundTitle(v.round, v.rounds)}
        ${panel}
        ${body}
        <div class="tb-members">${v.teams.map((t, i) => html`<div class="tb-member-row" style="--tc:${TC[i]}">${t.members.map((id) => { const s = v.seats.find((x) => x.id === id); return s ? html`<span class="member-chip">${avatar(s.avatar, 22)}${s.name}${id === v.giver ? raw(icon('mic', 12)) : ''}${reactionBubble({ seatIds: [id] })}</span>` : '' })}</div>`)}</div>
        ${teamBar(turnTeam?.name ?? '', v.teamTurn, giver ? html`<small>${raw(icon('mic', 14))} ${giver.name}</small>` : '')}
      </div>
    </div>`
  },
}

on({ 'tbo.act': (el) => sendAction({ type: JSON.parse(el.dataset.v) }) })
