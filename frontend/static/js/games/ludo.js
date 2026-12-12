/** Ludo board (server-authoritative; this animates moves step by step). */
import { html, raw, on, cx } from '../core/dom.js'
import { btn, avatar } from '../components/ui.js'
import { icon } from '../icons.js'
import { DieAnim, turnTimer, reactionBubble } from '../components/gameParts.js'
import { R, sendAction } from '../state/room.js'
import { S, motionScale } from '../state/settings.js'
import { feedback } from '../lib/feedback.js'
import { burst } from '../lib/confetti.js'
import { invalidate } from '../core/store.js'

const TRACK = [
  [1, 6], [2, 6], [3, 6], [4, 6], [5, 6], [6, 5], [6, 4], [6, 3], [6, 2], [6, 1], [6, 0], [7, 0], [8, 0],
  [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [9, 6], [10, 6], [11, 6], [12, 6], [13, 6], [14, 6], [14, 7], [14, 8],
  [13, 8], [12, 8], [11, 8], [10, 8], [9, 8], [8, 9], [8, 10], [8, 11], [8, 12], [8, 13], [8, 14], [7, 14], [6, 14],
  [6, 13], [6, 12], [6, 11], [6, 10], [6, 9], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8], [0, 7], [0, 6],
]
const START = { red: 0, green: 13, yellow: 26, blue: 39 }
const HOME_COL = {
  red: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]], green: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
  yellow: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]], blue: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
}
const YARD = { red: [0, 0], green: [9, 0], yellow: [9, 9], blue: [0, 9] }
const HOME_SPOT = { red: [6.6, 7.5], green: [7.5, 6.6], yellow: [8.4, 7.5], blue: [7.5, 8.4] }
const PALETTES = {
  Classic: { red: '#ef4444', green: '#22c55e', yellow: '#eab308', blue: '#3b82f6', board: '#ffffff', track: '#ffffff', line: '#cbd5e1' },
  Neon: { red: '#ff3b6b', green: '#39ff88', yellow: '#ffe14d', blue: '#3bc9ff', board: '#0b0b1a', track: '#16162e', line: '#2f2f55' },
  Wooden: { red: '#b5452f', green: '#5f7f3a', yellow: '#d39b2a', blue: '#3e6a8a', board: '#e8cfa6', track: '#f1dfbf', line: '#a98457' },
  Pastel: { red: '#f9a8b4', green: '#a7e3b8', yellow: '#fde68a', blue: '#a5c8f5', board: '#fffdf8', track: '#ffffff', line: '#e5e1f0' },
  Royal: { red: '#9f1239', green: '#065f46', yellow: '#b45309', blue: '#1e3a8a', board: '#f5efe0', track: '#fffaf0', line: '#c9b98f' },
}

function cellOf(color, r, idx) {
  if (r < 0) {
    const [x, y] = YARD[color]
    const s = [[1.5, 1.5], [3.5, 1.5], [1.5, 3.5], [3.5, 3.5]][idx]
    return [x + s[0], y + s[1]]
  }
  if (r >= 56) return HOME_SPOT[color]
  if (r > 50) { const c = HOME_COL[color][r - 51]; return [c[0] + 0.5, c[1] + 0.5] }
  const t = TRACK[(START[color] + r) % 52]
  return [t[0] + 0.5, t[1] + 0.5]
}

function star(x, y) {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const a = (Math.PI / 5) * i - Math.PI / 2
    const rr = i % 2 ? 0.17 : 0.38
    return `${x + 0.5 + Math.cos(a) * rr},${y + 0.5 + Math.sin(a) * rr}`
  }).join(' ')
  return `<polygon points="${pts}" fill="#94a3b8" opacity=".8"/>`
}

function boardSvg(pal, safe) {
  let s = `<rect width="15" height="15" rx="0.5" fill="${pal.board}"/>`
  for (const c of Object.keys(YARD)) {
    const [x, y] = YARD[c]
    s += `<rect x="${x + 0.1}" y="${y + 0.1}" width="5.8" height="5.8" rx="0.5" fill="${pal[c]}"/><rect x="${x + 0.8}" y="${y + 0.8}" width="4.4" height="4.4" rx="0.4" fill="${pal.track}"/>`
    for (const [a, b] of [[1.5, 1.5], [3.5, 1.5], [1.5, 3.5], [3.5, 3.5]]) s += `<circle cx="${x + a}" cy="${y + b}" r="0.6" fill="${pal[c]}" opacity=".35"/>`
  }
  TRACK.forEach(([x, y], i) => {
    const startColor = Object.keys(START).find((c) => START[c] === i)
    s += `<rect x="${x}" y="${y}" width="1" height="1" fill="${startColor ? pal[startColor] : pal.track}" stroke="${pal.line}" stroke-width="0.04"/>`
    if (!startColor && safe.includes(i)) s += star(x, y)
    if (startColor) s += `<path d="M${x + 0.3} ${y + 0.5} h0.4 m-0.15 -0.15 l0.15 0.15 l-0.15 0.15" stroke="#fff" stroke-width="0.08" fill="none" opacity=".9"/>`
  })
  for (const c of Object.keys(HOME_COL)) for (const [x, y] of HOME_COL[c]) s += `<rect x="${x}" y="${y}" width="1" height="1" fill="${pal[c]}" stroke="${pal.line}" stroke-width="0.04"/>`
  s += `<polygon points="6,6 9,6 7.5,7.5" fill="${pal.green}"/><polygon points="9,6 9,9 7.5,7.5" fill="${pal.yellow}"/><polygon points="9,9 6,9 7.5,7.5" fill="${pal.blue}"/><polygon points="6,9 6,6 7.5,7.5" fill="${pal.red}"/>`
  return s
}

function tokenSvg(color, style) {
  if (style === 'flat') return `<svg viewBox="0 0 40 48"><circle cx="20" cy="26" r="16" fill="${color}" stroke="#fff" stroke-width="4"/></svg>`
  if (style === 'gem') return `<svg viewBox="0 0 40 48"><polygon points="20,4 36,20 20,44 4,20" fill="${color}" stroke="#fff" stroke-width="3"/><polygon points="20,8 30,20 20,20" fill="#fff" opacity=".35"/></svg>`
  return `<svg viewBox="0 0 40 48"><ellipse cx="20" cy="44" rx="11" ry="3.5" fill="rgba(0,0,0,.3)"/><path d="M20 44 C14 34 6 27 6 17 a14 14 0 0 1 28 0 c0 10 -8 17 -14 27z" fill="#f8fafc" stroke="rgba(0,0,0,.25)" stroke-width="1.2"/><circle cx="20" cy="17" r="9.5" fill="${color}"/><circle cx="20" cy="17" r="9.5" fill="url(#tkshine)"/><ellipse cx="16.5" cy="13" rx="3.4" ry="2.4" fill="#fff" opacity=".7"/><defs><radialGradient id="tkshine" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#fff" stop-opacity=".25"/><stop offset="1" stop-color="#000" stop-opacity=".25"/></radialGradient></defs></svg>`
}

const st = { display: {}, animating: 0, die: new DieAnim(), busy: false, captured: null }

export const LudoBoard = {
  reset() { st.display = {}; st.animating = 0; st.busy = false },
  onEvent(e) {
    if (e.name === 'dice_rolled') { st.die.roll(e.payload.value); feedback('dice', 'dice') }
    if (e.name === 'no_moves') feedback('invalid')
    if (e.name === 'turn_forfeited') feedback('invalid', 'invalid')
    if (e.name === 'token_moved') {
      const m = e.payload
      st.animating++
      const steps = m.from < 0 ? [0] : Array.from({ length: m.to - m.from }, (_, i) => m.from + i + 1)
      const dt = 150 * (motionScale() || 0.01)
      steps.forEach((r, i) => setTimeout(() => {
        const cur = st.display[m.seatId] ?? [-1, -1, -1, -1]
        st.display = { ...st.display, [m.seatId]: cur.map((x, j) => (j === m.token ? r : x)) }
        feedback('step')
        invalidate()
      }, i * dt))
      setTimeout(() => {
        if (m.captured.length) {
          feedback('capture', 'capture')
          const out = { ...st.display }
          for (const c of m.captured) out[c.seatId] = (out[c.seatId] ?? []).map((x, j) => (j === c.token ? -1 : x))
          st.display = out
          st.captured = { at: Date.now() }
          const el = document.querySelector(`[data-key="ludo-${m.seatId}-${m.token}"]`)
          if (el) { const b = el.getBoundingClientRect(); burst(b.x + b.width / 2, b.y + b.height / 2, ['#ef4444', '#f97316', '#fde047']) }
        }
        if (m.home) {
          feedback('home')
          const el = document.querySelector(`[data-key="ludo-${m.seatId}-${m.token}"]`)
          if (el) { const b = el.getBoundingClientRect(); burst(b.x + b.width / 2, b.y + b.height / 2, ['#22c55e', '#facc15', '#3b82f6']) }
        }
        st.animating--
        invalidate()
      }, steps.length * dt + 60)
    }
  },
  keydown(e) {
    if (e.code === 'Space' && !e.repeat) { e.preventDefault(); roll(); return true }
    const v = R().state?.game
    if (/^[1-4]$/.test(e.key) && v?.phase === 'move') { move(Number(e.key) - 1); return true }
  },
  render(env, room) {
    const v = env.game
    if (st.animating === 0) st.display = { ...v.tokens }
    const pal = PALETTES[S().gameThemes.ludo] ?? PALETTES.Classic
    const style = S().tokenStyle
    const showHints = S().showHints
    const mine = env.controlledSeats
    const myTurn = !!v.turn && mine.includes(v.turn)
    const turnSeat = v.seats.find((s) => s.id === v.turn)
    if (!st.die.rolling && v.dice) st.die.set(v.dice)
    const occupancy = {}
    const tokens = v.seats.flatMap((s) => (st.display[s.id] ?? v.tokens[s.id] ?? []).map((r, i) => {
      const [x, y] = cellOf(s.color, r, i)
      const key = `${x},${y}`
      const k = (occupancy[key] = (occupancy[key] ?? -1) + 1)
      const canMove = myTurn && s.id === v.turn && v.phase === 'move' && v.movable.includes(i)
      return { s, i, r, x: x + (k ? (k % 2 ? 0.22 : -0.22) : 0), y: y + (k > 1 ? 0.22 : 0), canMove }
    }))
    const flash = st.captured && Date.now() - st.captured.at < 900
    const byColor = Object.fromEntries(v.seats.map((s) => [s.color, s]))
    const canRoll = myTurn && v.phase === 'roll' && !st.busy
    const plate = (color, side) => {
      const s = byColor[color]
      if (!s) return html`<div class="ludo-plate is-empty ${side}"></div>`
      const active = s.id === v.turn && !v.finished
      const home = (v.tokens[s.id] ?? []).filter((r) => r === 56).length
      const place = v.finishedOrder.indexOf(s.id)
      const you = mine.includes(s.id) && mine.length === 1
      return html`<div class="${cx('ludo-plate', side, active && 'is-active', place >= 0 && 'is-done')}" style="--pc:${pal[color]}" data-key="plate-${color}">
        <div class="plate-av"><span class="rel">${avatar(s.avatar, 50)}${reactionBubble({ seatIds: [s.id] })}</span>${s.isBot ? html`<span class="plate-tag">${raw(icon('bot', 11))}</span>` : ''}</div>
        <div class="plate-die">${active ? st.die.render({ size: 46, click: canRoll ? 'ludo.roll' : null, disabled: !canRoll, highlight: canRoll, label: canRoll ? 'Roll the dice' : `${s.name}'s die` }) : html`<span class="die-slot"></span>`}</div>
        <div class="plate-name">${place >= 0 ? html`${raw(icon('trophy', 12))} #${place + 1} ` : ''}${s.name}${you ? ' (you)' : ''}</div>
        <div class="plate-dots" aria-label="${home} of 4 tokens home">${[0, 1, 2, 3].map((k) => html`<i class="${k < home ? 'on' : ''}"></i>`)}</div>
      </div>`
    }
    const status = v.finished ? html`<b>Game over</b>`
      : myTurn ? (v.phase === 'roll'
        ? html`<b class="pulse-text">${room.mode === 'local' && turnSeat ? `${turnSeat.name}, tap` : 'Tap'} your die to roll</b><span class="hide-touch"> · or press <kbd>Space</kbd></span>`
        : html`<b class="pulse-text">Move a glowing token ${v.dice} step${v.dice === 1 ? '' : 's'}</b><span class="hide-touch"> · keys <kbd>1</kbd>–<kbd>4</kbd></span>`)
      : html`<span>${turnSeat?.name} ${v.phase === 'roll' ? 'is rolling' : 'is moving'}</span><span class="dots"><i></i><i></i><i></i></span>`
    return html`<div class="ludo-stage" style="--turn:${turnSeat ? pal[turnSeat.color] : 'transparent'}">
      <div class="ludo-layout">
        ${plate('red', 'tl')}${plate('green', 'tr')}
        <div class="board-square ludo-board ${turnSeat ? `turn-${turnSeat.color}` : ''}">
          <svg viewBox="0 0 15 15" class="ludo-svg" role="img" aria-label="Ludo board" data-static="ludo-${S().gameThemes.ludo}-${v.board.safe.join(',')}">${raw(boardSvg(pal, v.board.safe))}</svg>
          ${flash ? html`<div class="board-flash snake" data-key="cap-${st.captured.at}">Captured!</div>` : ''}
          ${tokens.map(({ s, i, r, x, y, canMove }) => html`<button type="button" class="${cx('ludo-token', canMove && 'can-move', canMove && showHints && 'glow')}" data-key="ludo-${s.id}-${i}"
            aria-label="${s.name} token ${i + 1}${canMove ? ', can move' : ''}" ${canMove ? raw(`data-click="ludo.move" data-v="${i}"`) : raw('disabled')}
            style="left:${(x / 15) * 100}%;top:${(y / 15) * 100}%;--c:${pal[s.color]}"><span class="ludo-token-in" data-key="lh-${s.id}-${i}-${r}">${raw(tokenSvg(pal[s.color], style))}</span></button>`)}
        </div>
        ${plate('blue', 'bl')}${plate('yellow', 'br')}
      </div>
      <div class="ludo-status">
        <div class="ludo-status-text">${status}</div>
        ${turnTimer(v.turnDeadline, env.serverNow, 20)}
      </div>
    </div>`
  },
}

async function roll() {
  const env = R().state
  const v = env?.game
  if (!v?.turn || st.busy || v.phase !== 'roll' || !env.controlledSeats.includes(v.turn)) return
  st.busy = true
  invalidate()
  await sendAction({ type: 'roll' }, v.turn)
  setTimeout(() => { st.busy = false; invalidate() }, 500)
}
function move(token) {
  const env = R().state
  const v = env?.game
  if (!v?.turn || !env.controlledSeats.includes(v.turn) || v.phase !== 'move') return
  if (!v.movable.includes(token)) { feedback('invalid', 'invalid'); return }
  sendAction({ type: 'move', token }, v.turn)
}

on({ 'ludo.roll': roll, 'ludo.move': (el) => move(JSON.parse(el.dataset.v)) })
