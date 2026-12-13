/** Quick Words: one big card with Correct / Pass buttons that keep score, plus optional timed rounds
 *  (30/60/90/120 s presets or a custom length). Offline. */
import { html, raw, on, cx } from '../core/dom.js'
import { icon } from '../icons.js'
import { topBar, rulesButton } from '../components/topbar.js'
import { segmented, skeleton, val } from '../components/ui.js'
import { Deck, loadWords, wordsReady, TABOO_THEMES, tabooVars } from './tabooWords.js'
import { volumeButton, tabooCard } from './tabooUi.js'
import { ui } from '../state/ui.js'
import { S, settings } from '../state/settings.js'
import { feedback } from '../lib/feedback.js'
import { navigate } from '../core/router.js'
import { invalidate } from '../core/store.js'

const MIN_T = 10, MAX_T = 600
const clampT = (t) => Math.max(MIN_T, Math.min(MAX_T, Math.round(Number(t) || 60)))
const fmtT = (t) => (t >= 60 ? `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}` : `${t}`)

/** timerOn: timed rounds; running: clock ticking; ended: time's up (results shown). */
const st = { category: 'all', deck: null, card: null, n: 0, correct: 0, passed: 0, timerOn: false, duration: 60, left: 0, running: false, ended: false, iv: null, flash: null }

function next(result) {
  if (st.ended) return
  if (result === 'correct') st.correct++
  else if (result === 'pass') st.passed++
  st.flash = result === 'correct' ? 'correct' : result === 'pass' ? 'skip' : null
  st.card = st.deck.next()
  st.n++
  feedback(result === 'correct' ? 'correct' : result === 'pass' ? 'skip' : 'card_flip', 'select')
  invalidate()
}
function stopClock() { clearInterval(st.iv); st.iv = null; st.running = false }
function resetScores() { st.correct = 0; st.passed = 0; st.ended = false; st.flash = null }
function setDuration(t) {
  st.duration = clampT(t)
  settings.set({ tabooQuickTimer: st.duration })
  if (!st.running) st.left = st.duration
  invalidate()
}
function startRound() {
  stopClock()
  resetScores()
  st.left = st.duration
  st.running = true
  next()
  feedback('start', 'select')
  st.iv = setInterval(() => {
    st.left--
    if (st.left <= 0) { st.left = 0; stopClock(); st.ended = true; feedback('round_end', 'complete') }
    else if (st.left <= 5) feedback('tick')
    invalidate()
  }, 1000)
}
function toggleTimer() {
  stopClock()
  st.timerOn = !st.timerOn
  st.left = st.duration
  resetScores()
  invalidate()
}

function stats() {
  const urgent = st.running && st.left <= 5
  const clock = st.timerOn ? fmtT(st.running || st.ended ? st.left : st.duration) : '∞'
  const pct = st.timerOn && st.duration ? (st.running || st.ended ? st.left : st.duration) / st.duration : 1
  return html`<div class="tq-stats" role="group" aria-label="Score">
    <div class="tq-stat is-correct" data-key="tqc-${st.correct}"><span class="tq-stat-num">${st.correct}</span><span class="tq-stat-lbl">Correct</span></div>
    <div class="${cx('tb-timer tq-clock', urgent && 'is-urgent', !st.timerOn && 'is-idle')}" role="timer" aria-label="${st.timerOn ? `${st.left} seconds left` : 'No timer'}" style="--p:${pct}">
      <span class="tb-timer-ic">${raw(icon(st.timerOn ? 'clock' : 'timer-off', 18))}</span>
      <span class="tb-timer-num">${clock}</span>
    </div>
    <div class="tq-stat is-pass" data-key="tqp-${st.passed}"><span class="tq-stat-num">${st.passed}</span><span class="tq-stat-lbl">Pass</span></div>
  </div>`
}

function timerSetup() {
  return html`<div class="tq-setup">
    <div class="tb-seg">${segmented({ value: st.duration, click: 'tq.timerLen', name: 'Round length', options: [30, 60, 90, 120].map((x) => ({ value: x, label: `${x}s` })) })}</div>
    <div class="tq-custom">
      <span class="tq-custom-lbl">Custom</span>
      <button type="button" class="tq-step" data-click="tq.step" data-v="-10" aria-label="10 seconds less" ${st.duration <= MIN_T ? raw('disabled') : ''}>${raw(icon('minus', 18))}</button>
      <input class="tq-input" type="number" inputmode="numeric" min="${MIN_T}" max="${MAX_T}" step="5" value="${st.duration}" data-change="tq.custom" aria-label="Round length in seconds">
      <span class="tq-custom-unit">sec</span>
      <button type="button" class="tq-step" data-click="tq.step" data-v="10" aria-label="10 seconds more" ${st.duration >= MAX_T ? raw('disabled') : ''}>${raw(icon('plus', 18))}</button>
    </div>
  </div>`
}

function results() {
  const total = st.correct + st.passed
  return html`<div class="tq-result flip-in" data-key="tq-res-${st.n}" role="status">
    <p class="tq-result-title">Time's up!</p>
    <div class="tq-result-row"><span class="is-correct"><b>${st.correct}</b> correct</span><span class="is-pass"><b>${st.passed}</b> passed</span></div>
    <p class="tq-result-sub">${total ? `${Math.round((st.correct / total) * 100)}% correct in ${fmtT(st.duration)}${st.duration >= 60 ? '' : 's'}` : 'No words played this round'}</p>
  </div>`
}

export const QuickWordPage = {
  enter() {
    ui.set({ gameContext: 'taboo-solo' })
    st.category = S().tabooCategory ?? 'all'
    st.duration = clampT(S().tabooQuickTimer ?? 60)
    st.left = st.duration
    loadWords().then(() => { st.deck = new Deck(st.category); st.card = st.deck.next(); st.n++; invalidate() }).catch(() => invalidate())
  },
  leave() { stopClock(); st.timerOn = false; st.ended = false; resetScores(); ui.set({ gameContext: null }) },
  keydown(e) {
    if (!st.deck || e.target.tagName === 'BUTTON' || e.target.tagName === 'INPUT') return
    const playing = !st.timerOn || st.running
    if (playing && (e.key === 'ArrowRight' || e.key === 'Enter' || e.code === 'Space')) { e.preventDefault(); next('correct'); return true }
    if (playing && (e.key === 'ArrowLeft' || e.key === 'Backspace')) { e.preventDefault(); next('pass'); return true }
  },
  render() {
    const theme = TABOO_THEMES['Party Neon']
    const bar = topBar({ back: () => navigate('/play/taboo'), title: 'Quick Words', needsServer: false, right: html`${volumeButton(S().sound)}${rulesButton('taboo')}`, cls: 'topbar-game' })
    if (!wordsReady() || !st.card) return html`<div class="taboo-page tb2" style="${tabooVars(theme)}">${bar}<main class="tb-main safe-pad">${skeleton('h-96')}</main></div>`
    const waiting = st.timerOn && !st.running && !st.ended
    const flash = st.flash
    st.flash = null
    return html`<div class="taboo-page tb2 tq-page" style="${tabooVars(theme)}">${bar}
      <main class="${cx('tb-main tq-main safe-pad', waiting && 'tq-compact')}">
        ${stats()}
        <div class="tb-stage tq-stage">
          ${st.ended ? results() : tabooCard({ word: st.card.word, taboo: st.card.taboo, key: `qc-${st.n}`, struck: true, flash })}
        </div>
        ${st.ended
          ? html`<div class="tb-actions"><button type="button" class="tb-btn is-correct tb-big" data-click="tq.start">${raw(icon('rotate-ccw', 20))}<span>Play again</span></button></div>`
          : waiting
            ? html`${timerSetup()}<div class="tb-actions"><button type="button" class="tb-btn is-correct tb-big" data-click="tq.start">${raw(icon('play', 20))}<span>Start ${fmtT(st.duration)}${st.duration >= 60 ? '' : 's'} round</span></button></div>`
            : html`<div class="tb-actions tq-actions">
                <button type="button" class="tb-btn is-wrong" data-click="tq.pass">${raw(icon('skip-forward', 20))}<span>Pass</span></button>
                <button type="button" class="tb-btn is-correct" data-click="tq.correct">${raw(icon('check', 20))}<span>Correct</span></button>
              </div>`}
        <div class="tq-tools">
          <button class="${cx('tb-tool', st.timerOn && 'is-on')}" data-click="tq.timer" aria-pressed="${st.timerOn ? 'true' : 'false'}">${raw(icon(st.timerOn ? 'timer' : 'timer-off', 18))}<span>${st.timerOn ? 'Timer on' : 'Timer off'}</span></button>
          ${st.running
            ? html`<button class="tb-tool" data-click="tq.stop">${raw(icon('pause', 18))}<span>End round</span></button>`
            : html`<button class="tb-tool" data-click="tq.reset" ${st.correct + st.passed === 0 ? raw('disabled') : ''}>${raw(icon('rotate-ccw', 18))}<span>Reset score</span></button>`}
        </div>
      </main></div>`
  },
}

on({
  'tq.correct': () => next('correct'),
  'tq.pass': () => next('pass'),
  'tq.start': () => startRound(),
  'tq.stop': () => { stopClock(); st.ended = true; feedback('round_end', 'complete'); invalidate() },
  'tq.reset': () => { resetScores(); invalidate() },
  'tq.timer': () => toggleTimer(),
  'tq.timerLen': (el) => setDuration(val(el)),
  'tq.step': (el) => setDuration(st.duration + val(el)),
  'tq.custom': (el) => { setDuration(el.value); el.value = st.duration },
})
