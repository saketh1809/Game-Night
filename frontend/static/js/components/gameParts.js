/** Pieces shared by several games: reactions, dice, player strip, turn timer, settings form. */
import { html, raw, on, cx, esc } from '../core/dom.js'
import { icon } from '../icons.js'
import { btn, switchCtl, segmented, field, avatar, val } from './ui.js'
import { roomStore, roomEmit } from '../state/room.js'
import { S, motionScale } from '../state/settings.js'
import { invalidate } from '../core/store.js'

// ---- reactions ------------------------------------------------------------------------
export const REACTIONS = [
  { id: 'thumbs_up', emoji: '👍', label: 'Thumbs up' }, { id: 'laugh', emoji: '😂', label: 'Laughing' },
  { id: 'clap', emoji: '👏', label: 'Clap' }, { id: 'fire', emoji: '🔥', label: 'Fire' },
  { id: 'heart', emoji: '❤️', label: 'Heart' }, { id: 'wow', emoji: '😮', label: 'Surprised' },
  { id: 'gg', emoji: '🤝', label: 'Good Game' }, { id: 'well_played', emoji: '🏆', label: 'Well Played' },
  { id: 'nice_move', emoji: '✨', label: 'Nice Move' },
]
const RBY = Object.fromEntries(REACTIONS.map((r) => [r.id, r]))
const picker = { open: false, cool: false }

export function reactionPicker() {
  return html`<div class="reaction-picker">
    ${picker.open ? html`<div class="reaction-menu pop-up">${REACTIONS.map((r, i) => html`<button class="reaction-opt" style="--i:${i}" data-click="react.send" data-v="${JSON.stringify(r.id)}"><span class="emoji">${r.emoji}</span>${r.label}</button>`)}</div>` : ''}
    ${btn({ variant: 'secondary', size: 'icon', icon: 'smile-plus', aria: 'Send a reaction', click: 'react.toggle', disabled: picker.cool, cls: 'fab', attrs: `aria-expanded="${picker.open}"` })}
  </div>`
}

/** Bubble over an avatar showing the latest reaction for these seats / member. */
export function reactionBubble({ seatIds = [], memberId } = {}) {
  if (!S().reactions) return ''
  const list = roomStore.get().reactions
  let latest = null
  for (let i = list.length - 1; i >= 0; i--) {
    const r = list[i]
    if ((memberId && r.id === memberId) || r.seats?.some((x) => seatIds.includes(x))) { latest = r; break }
  }
  if (!latest || Date.now() - latest.at > 2600) return ''
  const r = RBY[latest.reaction]
  return html`<span class="reaction-bubble" data-key="rb-${latest.at}"><span class="emoji">${r?.emoji}</span>${['gg', 'well_played', 'nice_move'].includes(latest.reaction) ? ` ${r?.label}` : ''}</span>`
}

on({
  'react.toggle': () => { picker.open = !picker.open; invalidate() },
  'react.send': async (el) => {
    picker.open = false
    if (picker.cool) return invalidate()
    picker.cool = true
    invalidate()
    setTimeout(() => { picker.cool = false; invalidate() }, 1600)
    await roomEmit('player_reaction', { reaction: val(el) })
  },
})
document.addEventListener('pointerdown', (e) => {
  if (picker.open && !(e.target instanceof Element && e.target.closest('.reaction-picker'))) { picker.open = false; invalidate() }
})

// ---- dice -----------------------------------------------------------------------------
const PIPS = {
  1: [[50, 50]], 2: [[28, 28], [72, 72]], 3: [[28, 28], [50, 50], [72, 72]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]], 5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]],
  6: [[28, 26], [72, 26], [28, 50], [72, 50], [28, 74], [72, 74]],
}
export function dieFace(value, size = 64, color = '#111827', bg = '#ffffff') {
  return `<svg viewBox="0 0 100 100" width="${size}" height="${size}" role="img" aria-label="Die showing ${value}"><defs><linearGradient id="dg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#e5e7eb"/></linearGradient></defs>
    <rect x="4" y="4" width="92" height="92" rx="20" fill="${bg === '#ffffff' ? 'url(#dg)' : bg}" stroke="rgba(0,0,0,.15)" stroke-width="3"/>
    ${(PIPS[value] ?? []).map(([x, y]) => `<circle cx="${x}" cy="${y}" r="9" fill="${color}"/>`).join('')}</svg>`
}

/** Tumbling die animation state. */
export class DieAnim {
  constructor() { this.face = 1; this.rolling = false; this.rollId = 0; this.timer = null }
  roll(value, onDone) {
    clearInterval(this.timer)
    this.rollId++
    const scale = motionScale()
    if (!scale) { this.face = value; this.rolling = false; invalidate(); onDone?.(); return }
    this.rolling = true
    let n = 0
    this.timer = setInterval(() => {
      n++
      this.face = 1 + Math.floor(Math.random() * 6)
      if (n >= 8) { clearInterval(this.timer); this.face = value; this.rolling = false; onDone?.() }
      invalidate()
    }, 65)
    invalidate()
  }
  set(value) { if (!this.rolling && value) this.face = value }
  render({ size = 68, click, disabled, highlight, label = 'Roll the dice' }) {
    return html`<button type="button" class="${cx('die', this.rolling && 'is-rolling', highlight && 'turn-ring')}" data-key="die" ${click && !disabled ? raw(`data-click="${click}"`) : raw('disabled')} aria-label="${label}" style="--size:${size}px">
      <span class="die-inner" data-key="die-${this.rollId}">${raw(dieFace(this.face, size))}</span></button>`
  }
}

// ---- player strip & timer -------------------------------------------------------------
export function playerStrip({ seats, turn, me, extra, colorOf }) {
  return html`<div class="player-strip no-scrollbar">${seats.map((s) => {
    const active = s.id === turn
    const col = colorOf?.(s)
    return html`<div class="${cx('pchip', active && 'is-active')}" data-key="ps-${s.id}" aria-current="${active}" style="${col ? `--pc:${col}` : ''}">
      <span class="rel">${avatar(s.avatar, 32, { ring: active })}${col ? html`<span class="pdot" style="background:${col}"></span>` : ''}${reactionBubble({ seatIds: [s.id] })}</span>
      <div class="min-w-0"><div class="pchip-name">${s.name}${me.includes(s.id) && me.length === 1 ? ' (you)' : ''}</div>
      <div class="pchip-sub">${extra?.(s) ?? (s.isBot ? 'Computer' : active ? 'Playing…' : '')}</div></div>
    </div>`
  })}</div>`
}

export function turnTimer(deadline, serverNow, total) {
  if (!deadline) return html`<div class="timer-bar is-empty"></div>`
  const offset = Date.now() - serverNow
  const left = Math.max(0, (deadline + offset - Date.now()) / 1000)
  const pct = Math.min(100, (left / total) * 100)
  return html`<div class="timer-bar" role="timer" aria-label="${Math.ceil(left)} seconds left" data-static="t-${deadline}">
    <div class="timer-fill" style="width:${pct}%;animation:drain ${left}s linear forwards, ${left > 5 ? `warn 0s ${left - 5}s forwards` : 'warn 0s forwards'}"></div></div>`
}

// ---- per-game settings form -----------------------------------------------------------
export const DEFAULT_GAME_SETTINGS = {
  rummy: { jokerMode: 'open', botStyle: 'mixed', turnTimer: true },
  sudoku: { difficulty: 'medium', mode: 'competitive', hints: 3, maxMistakes: 0, firstWins: true },
  ludo: { entryRule: 'six', captureBonus: true, homeBonus: true, threeSixesForfeit: true, safeStars: true, autoMoveSingle: true, turnTimer: true },
  snakes: { exactFinish: true, sixExtraTurn: true, playToEnd: false, turnTimer: true },
  taboo: { rounds: 3, duration: 60, category: 'all', skipPenalty: false, maxSkips: 0, opponentsSeeCard: true },
  chess: { hostColor: 'white', botLevel: 'medium', minutes: 0, increment: 0, allowUndo: true },
}
export const TABOO_CATEGORIES = [
  ['all', 'All'], ['general', 'General Knowledge'], ['movies', 'Movies'], ['sports', 'Sports'], ['food', 'Food'], ['technology', 'Technology'],
  ['animals', 'Animals'], ['places', 'Places'], ['objects', 'Everyday Objects'], ['entertainment', 'Entertainment'], ['random', 'Random'],
]
export const DIFFICULTIES = ['easy', 'medium', 'hard', 'expert', 'master', 'grandmaster']
const capz = (x) => x[0].toUpperCase() + x.slice(1)

const gsSetters = {}
/** ctx: which page owns this form; setter(key, value) applies a change. */
export function setGameSettingsHandler(ctx, setter) { gsSetters[ctx] = setter }

export function gameSettingsForm({ game, mode, value, ctx, disabled }) {
  const seg = (k, opts) => segmented({ value: JSON.stringify([k, value[k]]), click: 'gs.set', options: opts.map(([v, l]) => ({ value: JSON.stringify([k, v]), label: l })) })
  const sw = (k, label, hint) => switchCtl({ checked: !!value[k], label, hint, click: 'gs.toggle', v: k })
  const online = mode === 'online'
  let body
  switch (game) {
    case 'rummy':
      body = html`<div class="stack-3">
        ${field('Joker', seg('jokerMode', [['open', 'Open joker'], ['closed', 'Closed joker']]))}
        ${field('Computer style', seg('botStyle', ['mixed', 'beginner', 'smart', 'aggressive'].map((x) => [x, capz(x)])))}
        ${sw('turnTimer', 'Turn timer (30 seconds)', online ? 'When time runs out your turn is auto-played; two misses = drop' : 'Off = take as long as you like on your turn')}</div>`
      break
    case 'sudoku':
      body = html`<div class="stack-3">
        ${field('Difficulty', seg('difficulty', DIFFICULTIES.map((d) => [d, capz(d)])))}
        ${field('Mode', seg('mode', [['competitive', 'Race'], ['coop', 'Co-op']]))}
        ${field('Hints per player', seg('hints', [0, 1, 3, 5].map((n) => [n, String(n)])))}
        ${field('Mistake limit', seg('maxMistakes', [[0, 'None'], [3, '3'], [5, '5']]))}
        ${value.mode === 'competitive' ? sw('firstWins', 'First to finish ends the game', 'Off: everyone can finish for a full ranking') : ''}</div>`
      break
    case 'ludo':
      body = html`<div class="divide"><div class="pb-2">${field('Leave the yard on', seg('entryRule', [['six', 'A 6'], ['one_or_six', 'A 1 or 6']]))}</div>
        ${sw('safeStars', 'Safe stars', "Tokens on stars can't be captured")}
        ${sw('captureBonus', 'Bonus roll for a capture')}
        ${sw('homeBonus', 'Bonus roll for reaching home')}
        ${sw('threeSixesForfeit', 'Three 6s in a row ends the turn')}
        ${sw('autoMoveSingle', 'Auto-move when only one move')}
        ${online ? sw('turnTimer', '20-second turn timer') : ''}</div>`
      break
    case 'snakes':
      body = html`<div class="divide">
        ${sw('exactFinish', 'Exact roll to finish', 'Overshooting 100 means you stay put')}
        ${sw('sixExtraTurn', 'Roll again on a 6')}
        ${sw('playToEnd', 'Play on for 2nd, 3rd…')}
        ${online ? sw('turnTimer', '20-second auto-roll timer') : ''}</div>`
      break
    case 'taboo':
      body = html`<div class="stack-3">
        ${field('Round length', seg('duration', [30, 60, 90, 120].map((n) => [n, `${n}s`])))}
        ${field('Rounds', seg('rounds', [1, 2, 3, 5, 8].map((n) => [n, String(n)])))}
        ${online ? sw('opponentsSeeCard', 'Other team sees the card', 'So they can call taboo') : ''}
        <p class="tiny muted">Word categories are in Settings (gear icon) while you are in Taboo. Default: all categories mixed.</p></div>`
      break
    case 'chess':
      body = html`<div class="stack-3">
        ${mode === 'solo' ? field('Computer level', seg('botLevel', [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']])) : ''}
        ${field(mode === 'local' ? 'Player 1 plays' : mode === 'online' ? 'Host plays' : 'You play', seg('hostColor', [['white', '♔ White'], ['black', '♚ Black'], ['random', 'Random']]))}
        ${field('Clock (per player)', seg('minutes', [[0, 'None'], [3, '3 min'], [5, '5 min'], [10, '10 min'], [15, '15 min']]))}
        ${value.minutes ? field('Added per move', seg('increment', [[0, '0 s'], [2, '+2 s'], [5, '+5 s'], [10, '+10 s']])) : ''}
        ${mode === 'solo' ? sw('allowUndo', 'Allow take-backs', 'Undo your last move against the computer') : ''}</div>`
      break
  }
  return html`<fieldset class="${cx('gs', disabled && 'is-locked')}" data-gs="${esc(ctx)}" ${disabled ? raw('disabled') : ''}>${body}</fieldset>`
}

const gsCtx = (el) => gsSetters[el.closest('[data-gs]')?.getAttribute('data-gs')]
on({
  'gs.set': (el) => { const [k, v] = JSON.parse(val(el)); gsCtx(el)?.(k, v) },
  'gs.toggle': (el) => {
    const k = val(el)
    gsCtx(el)?.(k, el.getAttribute('aria-checked') !== 'true')
  },
  'gs.select': (el) => gsCtx(el)?.(val(el), el.value),
})

export { icon }
