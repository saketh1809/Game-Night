/** Party Mode: two teams pass one device. Offline. */
import { html, raw, on, cx } from '../core/dom.js'
import { icon } from '../icons.js'
import { topBar, rulesButton } from '../components/topbar.js'
import { btn, field, input, segmented, switchCtl, skeleton, val } from '../components/ui.js'
import { Deck, loadWords, wordsReady, categories, TABOO_THEMES, tabooVars } from './tabooWords.js'
import { volumeButton, roundTitle, scorePanel, tabooCard, actionRow, teamBar } from './tabooUi.js'
import { ui, confirmDialog } from '../state/ui.js'
import { S } from '../state/settings.js'
import { feedback } from '../lib/feedback.js'
import { celebrate } from '../lib/confetti.js'
import { navigate } from '../core/router.js'
import { invalidate } from '../core/store.js'

const st = { teams: ['Red Team', 'Green Team'], rounds: 3, duration: 60, category: 'all', skipPenalty: false,
  phase: 'setup', scores: [0, 0], team: 0, round: 1, card: null, log: [], left: 60, deck: null, endAt: 0, iv: null, flash: null, bump: 0 }

const delta = (r) => (r === 'correct' ? 1 : r === 'taboo' ? -1 : st.skipPenalty ? -1 : 0)

function startTurn() {
  st.deck ??= new Deck(st.category)
  st.log = []
  st.card = st.deck.next()
  st.endAt = Date.now() + st.duration * 1000
  st.left = st.duration
  st.phase = 'playing'
  feedback('start')
  clearInterval(st.iv)
  st.iv = setInterval(() => {
    const l = Math.max(0, Math.ceil((st.endAt - Date.now()) / 1000))
    if (l !== st.left) { if (l <= 5 && l > 0) feedback('countdown'); st.left = l; invalidate() }
    if (l <= 0) { clearInterval(st.iv); feedback('round_end', 'complete'); st.phase = 'summary'; invalidate() }
  }, 250)
  invalidate()
}
function mark(result) {
  if (!st.card || st.phase !== 'playing') return
  st.scores = st.scores.map((x, i) => (i === st.team ? x + delta(result) : x))
  st.log = [...st.log, { word: st.card.word, result }]
  st.card = st.deck.next()
  st.flash = { result, at: Date.now() }
  st.bump = Date.now()
  feedback(result === 'correct' ? 'correct' : result === 'skip' ? 'skip' : 'invalid', result === 'taboo' ? 'invalid' : 'select')
  invalidate()
}
function nextTurn() {
  if (st.team === 1 && st.round >= st.rounds) {
    st.phase = 'done'
    celebrate('big')
    feedback('victory')
    return invalidate()
  }
  if (st.team === 1) st.round++
  st.team = 1 - st.team
  st.phase = 'ready'
  invalidate()
}

const inGame = () => ['ready', 'playing', 'summary'].includes(st.phase)
const catName = (id) => categories().find((c) => c.id === id)?.name

export const PartyPage = {
  enter() { loadWords().then(invalidate).catch(invalidate); if (st.phase === 'done') st.phase = 'setup'; ui.set({ gameContext: 'taboo-solo' }) },
  leave() { clearInterval(st.iv); if (st.phase === 'playing') st.phase = 'ready'; ui.set({ gameContext: null }) },
  guard() {
    if (!inGame()) return null
    return (proceed) => confirmDialog({ title: 'Are you sure you want to exit?', danger: true, confirm: 'Exit game', cancel: 'Keep playing', onConfirm: () => { clearInterval(st.iv); st.phase = 'setup'; proceed() },
      body: `The game is not finished. ${st.teams[0]} ${st.scores[0]} : ${st.scores[1]} ${st.teams[1]}. If you exit, these scores are lost.` })
  },
  unsafeUnload: () => inGame(),
  keydown(e) {
    if (st.phase !== 'playing') return
    if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'c') { mark('correct'); return true }
    if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'x' || e.key.toLowerCase() === 'w') { mark('taboo'); return true }
  },
  render() {
    const theme = TABOO_THEMES['Party Neon']
    const bar = topBar({ back: () => navigate('/play/taboo'), title: 'Party Mode', needsServer: false, right: html`${volumeButton(S().sound)}${rulesButton('taboo')}`, cls: 'topbar-game' })
    const page = (body, cls = '') => html`<div class="${cx('taboo-page tb2', cls)}" style="${tabooVars(theme)}">${bar}<main class="tb-main safe-pad">${body}</main></div>`
    if (!wordsReady()) return page(skeleton('h-96'))
    const turnCorrect = st.log.filter((l) => l.result === 'correct').length
    const panel = (left) => scorePanel({
      teams: st.teams.map((t, i) => ({ name: t, score: st.scores[i], sub: i === st.team && st.phase !== 'done' ? html`${raw(icon('check', 14))} ${turnCorrect}` : html`${raw(icon('arrow-right', 14))}`, subTitle: 'Correct this turn' })),
      active: st.phase === 'done' ? null : st.team, left, total: st.duration, label: `${st.duration}s`,
    })
    if (st.phase === 'setup') {
      return page(html`<div class="tb-setup pop-in">
        <h2 class="tb-round">Party Mode</h2>
        <div class="tb-sheet stack-4">
          <div class="grid-2 gap-2">${st.teams.map((t, i) => html`<label class="tb-team-input" style="--tc:${i ? '#16a34a' : '#e11d2e'}"><span>Team ${i + 1}</span>${input({ value: t, maxLength: 18, input: `tp.team${i}`, aria: `Team ${i + 1} name` })}</label>`)}</div>
          ${field('Round length', segmented({ value: st.duration, click: 'tp.duration', options: [30, 60, 90, 120].map((x) => ({ value: x, label: `${x}s` })) }))}
          ${field('Rounds', segmented({ value: st.rounds, click: 'tp.rounds', options: [1, 2, 3, 5, 8].map((x) => ({ value: x, label: String(x) })) }))}
          <p class="tiny muted">Word categories: Settings (gear icon). Default is all categories mixed.</p>
          <button class="tb-btn is-correct tb-big" data-click="tp.start">${raw(icon('play', 20))}<span>Start game</span></button>
        </div></div>`)
    }
    if (st.phase === 'ready') {
      return page(html`${roundTitle(st.round, st.rounds)}${panel(null)}
        <div class="tb-ready pop-in" data-key="ready-${st.round}-${st.team}">
          <div class="tb-ready-card" style="--tc:${st.team ? '#16a34a' : '#e11d2e'}">
            <p class="tb-ready-eyebrow">${raw(icon('mic', 18))} Next up</p>
            <h3 class="tb-ready-team">${st.teams[st.team]}</h3>
            <p class="tb-ready-text">Hand the phone to your clue giver. Your team guesses; ${st.teams[1 - st.team]} watches for forbidden words.</p>
            <button class="tb-btn is-pass tb-big glow" data-click="tp.turn">${raw(icon('play', 20))}<span>Start ${st.duration}s turn</span></button>
          </div>
        </div>
        ${teamBar(st.teams[st.team], st.team)}`)
    }
    if (st.phase === 'playing' && st.card) {
      const flash = st.flash && Date.now() - st.flash.at < 600 ? st.flash.result : null
      if (flash) setTimeout(invalidate, 620)
      return page(html`${panel(st.left)}
        ${tabooCard({ word: st.card.word, taboo: st.card.taboo, flash, key: `pc-${st.card.word}` })}
        ${actionRow({ wrong: { name: 'tp.mark', v: 'taboo' }, correct: { name: 'tp.mark', v: 'correct' } })}`, 'is-playing')
    }
    if (st.phase === 'summary') {
      const pts = st.log.reduce((a, l) => a + delta(l.result), 0)
      return page(html`${roundTitle(st.round, st.rounds)}${panel(0)}
        <div class="tb-sheet stack-3 pop-in">
          <h3 class="tb-sheet-title">Time's up! ${st.teams[st.team]} ${pts >= 0 ? 'scored' : 'lost'} ${Math.abs(pts)} point${Math.abs(pts) === 1 ? '' : 's'}</h3>
          <ul class="tb-log">${st.log.length === 0 ? html`<li class="muted">No words this turn.</li>` : ''}${st.log.map((l, i) => html`<li class="slide-in" style="--i:${i}"><span>${l.word}</span><span class="${cx('tb-res', `is-${l.result}`)}">${l.result === 'taboo' ? 'wrong' : l.result === 'skip' ? 'pass' : 'correct'}</span></li>`)}</ul>
          <button class="tb-btn is-correct tb-big" data-click="tp.next"><span>${st.team === 1 && st.round >= st.rounds ? 'See results' : `Next: ${st.teams[1 - st.team]}`}</span>${raw(icon('arrow-right', 20))}</button>
        </div>
        ${teamBar(st.teams[st.team], st.team)}`)
    }
    if (st.phase === 'done') {
      const tie = st.scores[0] === st.scores[1]
      const w = st.scores[0] > st.scores[1] ? 0 : 1
      return page(html`${panel(null)}<div class="tb-ready pop-in">
        <div class="tb-ready-card" style="--tc:${tie ? '#f59e0b' : w ? '#16a34a' : '#e11d2e'}">
          <span class="trophy-bounce">${raw(icon('trophy', 56))}</span>
          <h3 class="tb-ready-team">${tie ? "It's a tie!" : `${st.teams[w]} wins!`}</h3>
          <p class="tb-ready-text">${st.teams[0]} ${st.scores[0]} : ${st.scores[1]} ${st.teams[1]}</p>
          <div class="row-2 center-x"><button class="tb-btn is-pass" data-click="tp.home"><span>Home</span></button><button class="tb-btn is-correct" data-click="tp.rematch">${raw(icon('rotate-ccw', 18))}<span>Rematch</span></button></div>
        </div></div>`)
    }
    return page('')
  },
}

on({
  'tp.team0': (el) => { st.teams[0] = el.value },
  'tp.team1': (el) => { st.teams[1] = el.value },
  'tp.duration': (el) => { st.duration = val(el); invalidate() },
  'tp.rounds': (el) => { st.rounds = val(el); invalidate() },
  'tp.category': (el) => { st.category = el.value; st.deck = new Deck(st.category) },
  'tp.skipPenalty': () => { st.skipPenalty = !st.skipPenalty; invalidate() },
  'tp.start': () => { st.category = S().tabooCategory ?? 'all'; st.deck = new Deck(st.category); Object.assign(st, { scores: [0, 0], team: 0, round: 1, phase: 'ready' }); feedback('click'); invalidate() },
  'tp.turn': startTurn,
  'tp.mark': (el) => mark(val(el)),
  'tp.next': nextTurn,
  'tp.home': () => { st.phase = 'setup'; navigate('/') },
  'tp.rematch': () => { Object.assign(st, { scores: [0, 0], round: 1, team: 0, phase: 'ready' }); invalidate() },
})
