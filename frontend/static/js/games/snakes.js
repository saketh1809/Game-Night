/** Snakes & Ladders board (server-authoritative; this only animates). */
import { html, raw, on, cx } from '../core/dom.js'
import { btn } from '../components/ui.js'
import { DieAnim, playerStrip, turnTimer } from '../components/gameParts.js'
import { R, sendAction } from '../state/room.js'
import { S, motionScale } from '../state/settings.js'
import { feedback } from '../lib/feedback.js'
import { burst } from '../lib/confetti.js'
import { invalidate } from '../core/store.js'

export const TOKEN_COLORS = ['#ef4444', '#3b82f6', '#22c55e', '#eab308']
const THEMES = {
  'Classic Board': { a: '#fef3c7', b: '#fde68a', text: '#78350f', frame: '#b45309', bg: '#fffbeb' },
  'Jungle Adventure': { a: '#bbf7d0', b: '#86efac', text: '#14532d', frame: '#166534', bg: '#052e16' },
  'Wooden Board': { a: '#e7c9a0', b: '#d4a373', text: '#3f2a14', frame: '#6b4423', bg: '#3b2716' },
  'Colorful Cartoon': { a: '#fbcfe8', b: '#bfdbfe', text: '#1e1b4b', frame: '#7c3aed', bg: '#faf5ff' },
  'Space Adventure': { a: '#1e1b4b', b: '#312e81', text: '#e0e7ff', frame: '#818cf8', bg: '#020617' },
}

export function squareXY(n) {
  const row = Math.floor((n - 1) / 10)
  let col = (n - 1) % 10
  if (row % 2 === 1) col = 9 - col
  return { x: (col + 0.5) * 10, y: (9 - row + 0.5) * 10 }
}

function ladder(from, to) {
  const a = squareXY(from), b = squareXY(to)
  const dx = b.x - a.x, dy = b.y - a.y
  const len = Math.hypot(dx, dy)
  const nx = (-dy / len) * 1.6, ny = (dx / len) * 1.6
  const rungs = Math.max(2, Math.floor(len / 4))
  let r = ''
  for (let i = 0; i < rungs; i++) {
    const t = (i + 0.5) / rungs
    r += `<line x1="${a.x + dx * t + nx}" y1="${a.y + dy * t + ny}" x2="${a.x + dx * t - nx}" y2="${a.y + dy * t - ny}" stroke-width="0.6"/>`
  }
  return `<g stroke="#92400e" stroke-linecap="round" class="ladder"><line x1="${a.x + nx}" y1="${a.y + ny}" x2="${b.x + nx}" y2="${b.y + ny}" stroke-width="0.9"/><line x1="${a.x - nx}" y1="${a.y - ny}" x2="${b.x - nx}" y2="${b.y - ny}" stroke-width="0.9"/>${r}</g>`
}

function snakePath(from, to) {
  const a = squareXY(from), b = squareXY(to)
  const dx = b.x - a.x, dy = b.y - a.y
  const nx = -dy * 0.25, ny = dx * 0.25
  return `M ${a.x} ${a.y} C ${a.x + dx * 0.3 + nx} ${a.y + dy * 0.3 + ny}, ${a.x + dx * 0.7 - nx} ${a.y + dy * 0.7 - ny}, ${b.x} ${b.y}`
}

function snake(from, to, hue, i) {
  const a = squareXY(from)
  const d = snakePath(from, to)
  const color = `hsl(${hue} 70% 40%)`
  return `<g class="snake" style="--i:${i}"><path d="${d}" stroke="${color}" stroke-width="2.6" fill="none" stroke-linecap="round" opacity=".9"/>
    <path d="${d}" stroke="hsl(${hue} 80% 65%)" stroke-width="0.7" fill="none" stroke-dasharray="1.2 1.6" stroke-linecap="round"/>
    <circle cx="${a.x}" cy="${a.y}" r="2.2" fill="${color}"/><circle cx="${a.x - 0.8}" cy="${a.y - 0.6}" r="0.5" fill="#fff"/><circle cx="${a.x + 0.8}" cy="${a.y - 0.6}" r="0.5" fill="#fff"/>
    <path d="M ${a.x} ${a.y + 2} l -0.5 1.2 M ${a.x} ${a.y + 2} l 0.5 1.2" stroke="#dc2626" stroke-width="0.35" class="tongue"/></g>`
}

const st = { display: {}, animating: 0, die: new DieAnim(), busy: false, sliding: {}, flash: null }

export const SnakesBoard = {
  reset() { st.display = {}; st.animating = 0; st.sliding = {}; st.busy = false },
  onEvent(e) {
    if (e.name !== 'dice_rolled') return
    const r = e.payload
    const scale = motionScale() || 0.01
    st.die.roll(r.value)
    feedback('dice', 'dice')
    st.animating++
    const step = 170 * scale
    let t = 560 * scale
    r.path.forEach((sq) => {
      setTimeout(() => { st.display = { ...st.display, [r.seatId]: sq }; feedback('step'); invalidate() }, t)
      t += step
    })
    if (r.via === 'ladder' || r.via === 'snake') {
      setTimeout(() => {
        feedback(r.via === 'ladder' ? 'ladder' : 'snake', r.via === 'snake' ? 'capture' : undefined)
        st.sliding = { ...st.sliding, [r.seatId]: r.via }
        st.flash = { via: r.via, at: Date.now() }
        st.display = { ...st.display, [r.seatId]: r.to }
        invalidate()
      }, t + 150)
      t += 800 * scale
    }
    setTimeout(() => {
      st.animating--
      st.sliding = { ...st.sliding, [r.seatId]: null }
      if (r.to === 100) {
        feedback('home')
        const el = document.querySelector(`[data-key="snk-tok-${r.seatId}"]`)
        if (el) { const b = el.getBoundingClientRect(); burst(b.x + b.width / 2, b.y, ['#facc15', '#f97316', '#22c55e']) }
      }
      invalidate()
    }, t)
  },
  keydown(e) {
    if (e.code === 'Space' && !e.repeat) { e.preventDefault(); roll(); return true }
  },
  render(env, room) {
    const v = env.game
    if (st.animating === 0) st.display = { ...v.positions }
    const theme = THEMES[S().gameThemes.snakes] ?? THEMES['Classic Board']
    const boardColor = S().boardColor
    const mine = env.controlledSeats
    const myTurn = !!v.turn && mine.includes(v.turn)
    const local = room.mode === 'local'
    const turnSeat = v.seats.find((s) => s.id === v.turn)
    const idx = Object.fromEntries(v.seats.map((s, i) => [s.id, TOKEN_COLORS[i % 4]]))
    const colorOf = (s) => idx[s.id] ?? '#888'
    const groups = {}
    for (const s of v.seats) (groups[st.display[s.id] ?? 0] ??= []).push(s.id)
    if (!st.die.rolling && v.lastRoll) st.die.set(v.lastRoll.value)

    const boardKey = `snk-${S().gameThemes.snakes}-${boardColor}-${JSON.stringify(v.board)}`
    let cells = ''
    for (let k = 0; k < 100; k++) {
      const r = 9 - Math.floor(k / 10), c = k % 10
      const n = r % 2 === 0 ? r * 10 + c + 1 : r * 10 + (9 - c) + 1
      cells += `<div class="snk-cell" style="${boardColor ? '' : `background:${(r + c) % 2 ? theme.a : theme.b}`}"><span style="color:${theme.text}">${n}</span>${n === 100 ? '<b class="flag">🏁</b>' : ''}</div>`
    }
    const svg = Object.entries(v.board.ladders).map(([a, b]) => ladder(Number(a), b)).join('') +
      Object.entries(v.board.snakes).map(([a, b], i) => snake(Number(a), b, [120, 90, 30, 280, 200, 340, 150, 60][i % 8], i)).join('')

    const flash = st.flash && Date.now() - st.flash.at < 900 ? st.flash : null
    return html`<div class="game-area snakes-area landscape-split" style="background:linear-gradient(${theme.bg}, transparent 70%)">
      <div class="strip-col">${playerStrip({ seats: v.seats, turn: v.turn, me: mine, colorOf, extra: (s) => (v.finishedOrder.includes(s.id) ? `Finished #${v.finishedOrder.indexOf(s.id) + 1}` : `Square ${v.positions[s.id] || 'start'}`) })}</div>
      <div class="board-square snk-board">
        <div class="snk-static" data-static="${boardKey}">
          <div class="snk-grid" style="border-color:${theme.frame};${boardColor ? `background:${boardColor}` : ''}">${raw(cells)}</div>
          <svg viewBox="0 0 100 100" class="snk-svg">${raw(svg)}</svg>
        </div>
        ${flash ? html`<div class="board-flash ${flash.via}" data-key="fl-${flash.at}">${flash.via === 'ladder' ? 'Up the ladder!' : 'Snake! Slide down…'}</div>` : ''}
        ${v.seats.map((s) => {
          const pos = st.display[s.id] ?? 0
          const group = groups[pos] ?? [s.id]
          const k = group.indexOf(s.id)
          const off = group.length > 1 ? [(k % 2) * 2.4 - 1.2, Math.floor(k / 2) * 2.4 - 1.2] : [0, 0]
          const p = pos ? squareXY(pos) : { x: 0, y: 0 }
          const slide = st.sliding[s.id]
          return html`<div class="${cx('snk-token', !pos && 'is-off', slide && `is-${slide}`, s.id === v.turn && 'is-turn')}" data-key="snk-tok-${s.id}"
            style="left:${p.x + off[0]}%;top:${p.y + off[1]}%;--c:${colorOf(s)}"><span class="snk-token-in" data-key="hop-${s.id}-${pos}"></span></div>`
        })}
      </div>
      <div class="controls-col">
        ${turnTimer(v.turnDeadline, env.serverNow, 20)}
        <div class="row-4">
          ${st.die.render({ size: 68, click: myTurn ? 'snk.roll' : null, disabled: !myTurn || st.busy || v.finished, highlight: myTurn && !st.busy && !v.finished })}
          <div class="min-w-40">
            ${v.finished ? html`<p class="bold">Game over</p>` : myTurn ? btn({ size: 'lg', label: local && turnSeat ? `${turnSeat.name}: Roll` : 'Roll the dice', click: 'snk.roll', disabled: st.busy, cls: 'roll-btn' })
              : html`<p class="small muted">${turnSeat ? html`${turnSeat.name} is rolling<span class="dots"><i></i><i></i><i></i></span>` : ''}</p>`}
            ${myTurn && !v.finished ? html`<p class="tiny muted mt-1 hide-touch">or press <kbd>Space</kbd></p>` : ''}
          </div>
        </div>
      </div>
    </div>`
  },
}

async function roll() {
  const v = R().state?.game
  const env = R().state
  if (!v?.turn || st.busy || v.finished || !env.controlledSeats.includes(v.turn)) return
  st.busy = true
  invalidate()
  await sendAction({ type: 'roll' }, v.turn)
  setTimeout(() => { st.busy = false; invalidate() }, 600)
}

on({ 'snk.roll': roll })
