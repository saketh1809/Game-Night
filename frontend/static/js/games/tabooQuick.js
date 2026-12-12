/** Quick Words: one big card, tap for the next word. Offline. */
import { html, raw, on, cx } from '../core/dom.js'
import { icon } from '../icons.js'
import { topBar, rulesButton } from '../components/topbar.js'
import { btn, segmented, skeleton, val } from '../components/ui.js'
import { Deck, loadWords, wordsReady, categories, TABOO_THEMES, tabooVars } from './tabooWords.js'
import { volumeButton, tabooCard } from './tabooUi.js'
import { ui } from '../state/ui.js'
import { S } from '../state/settings.js'
import { feedback } from '../lib/feedback.js'
import { navigate } from '../core/router.js'
import { invalidate } from '../core/store.js'

const st = { category: S().tabooCategory ?? 'all', deck: null, card: null, n: 0, showTaboo: false, timer: null, left: 0, iv: null, swipe: 0 }

function next(dir = 1) {
  st.card = st.deck.next()
  st.n++
  st.swipe = dir
  feedback('card_flip', 'select')
  invalidate()
}
function setCategory(c) { st.category = c; st.deck = new Deck(c); next() }
function setTimer(t) {
  clearInterval(st.iv)
  st.timer = t
  if (!t) return invalidate()
  st.left = t
  st.iv = setInterval(() => {
    st.left--
    if (st.left <= 0) { feedback('round_end', 'complete'); clearInterval(st.iv); st.left = 0 }
    else if (st.left <= 5) feedback('tick')
    invalidate()
  }, 1000)
  invalidate()
}

export const QuickWordPage = {
  enter() {
    ui.set({ gameContext: 'taboo-solo' })
    st.category = S().tabooCategory ?? 'all'
    loadWords().then(() => { st.deck = new Deck(st.category); st.card = st.deck.next(); st.n++; invalidate() }).catch(() => invalidate())
  },
  leave() { clearInterval(st.iv); st.timer = null; ui.set({ gameContext: null }) },
  keydown(e) {
    if ((e.code === 'Space' || e.key === 'ArrowRight' || e.key === 'Enter') && st.deck && e.target.tagName !== 'BUTTON') { e.preventDefault(); next(); return true }
  },
  render() {
    const theme = TABOO_THEMES['Party Neon']
    const bar = topBar({ back: () => navigate('/play/taboo'), title: 'Quick Words', needsServer: false, right: html`${volumeButton(S().sound)}${rulesButton('taboo')}`, cls: 'topbar-game' })
    if (!wordsReady() || !st.card) return html`<div class="taboo-page tb2" style="${tabooVars(theme)}">${bar}<main class="tb-main safe-pad">${skeleton('h-96')}</main></div>`
    const cats = categories()
    const urgent = st.timer && st.left <= 5
    return html`<div class="taboo-page tb2" style="${tabooVars(theme)}">${bar}
      <main class="tb-main safe-pad">
        <button class="tb-stage" data-click="tq.next" aria-label="Word: ${st.card.word}. Tap for the next word.">
          ${tabooCard({ word: st.card.word, taboo: st.card.taboo, key: `qc-${st.n}`, struck: true })}
        <p class="tb-keys">Tap the card for the next word</p>
        </button>
        <div class="tb-tools">
          <button class="${cx('tb-tool', st.timer && 'is-on', urgent && 'is-urgent')}" data-click="tq.timer" aria-label="Timer">${raw(icon(st.timer ? 'timer' : 'timer-off', 18))}<span>${st.timer ? `${st.left}s` : 'Timer'}</span></button>
        </div>
        ${st.timer !== null ? html`<div class="tb-seg">${segmented({ value: st.timer, click: 'tq.timerLen', options: [30, 60, 90, 120].map((x) => ({ value: x, label: `${x}s` })) })}</div>` : ''}
      </main></div>`
  },
}

on({
  'tq.next': () => next(),
  'tq.cat': (el) => setCategory(val(el)),
  'tq.shuffle': () => { st.deck.refill(); next() },
  'tq.taboo': () => { st.showTaboo = !st.showTaboo; invalidate() },
  'tq.timer': () => setTimer(st.timer ? null : 60),
  'tq.timerLen': (el) => setTimer(val(el)),
})
