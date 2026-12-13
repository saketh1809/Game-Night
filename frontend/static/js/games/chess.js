/** Chess board: click or drag to move, animated moves, clocks, move list,
 *  draw offers, take-backs against the computer, and a spectator view. */
import { html, raw, on, cx } from '../core/dom.js'
import { icon } from '../icons.js'
import { btn, avatar } from '../components/ui.js'
import { reactionBubble } from '../components/gameParts.js'
import { R, sendAction } from '../state/room.js'
import { S, motionScale } from '../state/settings.js'
import { confirmDialog } from '../state/ui.js'
import { feedback } from '../lib/feedback.js'
import { burst } from '../lib/confetti.js'
import { invalidate } from '../core/store.js'

const FILES = 'abcdefgh'
const sqName = (i) => FILES[i % 8] + (Math.floor(i / 8) + 1)
const sqIndex = (n) => FILES.indexOf(n[0]) + 8 * (Number(n[1]) - 1)
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }

export const BOARD_THEMES = {
  'Classic Wood': { light: '#f0d9b5', dark: '#b58863', frame: '#5a3a1e', hl: 'rgb(255 214 10 / .45)' },
  'Tournament Green': { light: '#eeeed2', dark: '#769656', frame: '#3d4f2b', hl: 'rgb(246 246 105 / .55)' },
  Ocean: { light: '#dee3e6', dark: '#7a9db2', frame: '#2b4252', hl: 'rgb(130 220 255 / .5)' },
  Marble: { light: '#f4f1ec', dark: '#a7a29c', frame: '#4a4642', hl: 'rgb(255 196 87 / .5)' },
  Midnight: { light: '#7d86a8', dark: '#3b4266', frame: '#151a33', hl: 'rgb(139 116 255 / .55)' },
}

// Original piece drawings, 45x45 viewBox. fill/stroke come from CSS variables per colour.
const SHAPES = {
  p: '<circle cx="22.5" cy="12.5" r="5.5"/><path d="M17 21.5c0-3 2.5-4.5 5.5-4.5s5.5 1.5 5.5 4.5c0 2-1.2 3.4-2.6 4.3 1.6 3 3.6 6.2 3.6 10.2H16c0-4 2-7.2 3.6-10.2-1.4-.9-2.6-2.3-2.6-4.3z"/><rect x="12" y="35.5" width="21" height="4.5" rx="2"/>',
  r: '<path d="M12 9h4.5v3.5h3.6V9h4.8v3.5h3.6V9H33v7l-3 3v12.5l2.5 3H12.5l2.5-3V19l-3-3z"/><rect x="10" y="35" width="25" height="5" rx="2"/><path d="M15 19h15" class="line"/>',
  n: '<path d="M14 35c0-6 3-9 6-12.5-2.5.3-4.8 1.6-6.8 3.2l-2.4-3.4c1.2-4.2 4.8-8 9.2-10.6l-.4-4.2 3.6 2.6c7.4.6 12.3 6.8 12.3 14.6 0 4.2-1.4 7.8-2.5 10.3z"/><rect x="11" y="35" width="24" height="5" rx="2"/><circle cx="20" cy="15.5" r="1.4" class="eye"/>',
  b: '<path d="M22.5 6.5a3 3 0 1 1 0 6 3 3 0 0 1 0-6z"/><path d="M22.5 12c6 4.5 8.5 9 8.5 13.2 0 3.6-2 6-4.5 7.3l1 2.5h-10l1-2.5c-2.5-1.3-4.5-3.7-4.5-7.3 0-4.2 2.5-8.7 8.5-13.2z"/><rect x="11.5" y="35" width="22" height="5" rx="2"/><path d="M22.5 18.5v7M19 22h7" class="line"/>',
  q: '<circle cx="9" cy="12" r="2.6"/><circle cx="16" cy="9" r="2.6"/><circle cx="22.5" cy="7.6" r="2.6"/><circle cx="29" cy="9" r="2.6"/><circle cx="36" cy="12" r="2.6"/><path d="M9 14l4.5 15h19L37 14l-6.5 8.5L29 11l-3.8 11.5L22.5 10l-2.7 12.5L16 11l-1.5 11.5z"/><path d="M13 29.5h19l1.5 5.5h-22z"/><rect x="10.5" y="35" width="24" height="5" rx="2"/>',
  k: '<path d="M22.5 4.5v8M18.5 8.5h8" class="line thick"/><path d="M22.5 13.5c4 0 6 2.5 6 5.5 3-2 9-1.5 9.5 3.5.4 4-3 7-6 8.5H13c-3-1.5-6.4-4.5-6-8.5.5-5 6.5-5.5 9.5-3.5 0-3 2-5.5 6-5.5z"/><path d="M13 30.5h19l1.5 4.5h-22z"/><rect x="10.5" y="35" width="24" height="5" rx="2"/>',
}
export function pieceSvg(p, size) {
  const white = p === p.toUpperCase()
  return `<svg viewBox="0 0 45 45" class="cp ${white ? 'cp-w' : 'cp-b'}" ${size ? `width="${size}" height="${size}"` : ''} aria-hidden="true">${SHAPES[p.toLowerCase()]}</svg>`
}

const st = { selected: null, promo: null, drag: null, anim: null, lastPly: -1, flipped: false, tick: null, justDragged: 0, busy: false }

const view = () => R().state?.game
const env = () => R().state

function orientation(v, room) {
  let bottom = v.myColor ?? 'w'
  if (room.mode === 'local') bottom = S().chessFlip ? v.turnColor : (v.colors[env().controlledSeats[0]] ?? 'w')
  if (st.flipped) bottom = bottom === 'w' ? 'b' : 'w'
  return bottom
}

function legalFrom(v, from) { return v.legal.filter((m) => m.startsWith(from)) }

async function tryMove(from, to) {
  const v = view()
  if (!v) return false
  const opts = v.legal.filter((m) => m.slice(0, 4) === from + to)
  if (!opts.length) return false
  st.selected = null
  if (opts.length > 1) { st.promo = { from, to, color: v.turnColor }; invalidate(); return true }
  send(opts[0])
  return true
}
async function send(uci) {
  st.busy = true
  st.promo = null
  invalidate()
  const r = await sendAction({ type: 'move', uci }, env().turn?.[0])
  st.busy = false
  if (!r.ok) feedback('invalid', 'invalid')
  invalidate()
}

function clickSquare(name) {
  const v = view()
  if (!v || Date.now() - st.justDragged < 150) return
  const piece = v.board[sqIndex(name)]
  const mine = piece && (piece === piece.toUpperCase() ? 'w' : 'b') === v.turnColor && v.legal.length
  if (st.selected && st.selected !== name && legalFrom(v, st.selected).some((m) => m.slice(2, 4) === name)) { tryMove(st.selected, name); return }
  if (mine && legalFrom(v, name).length) { st.selected = st.selected === name ? null : name; feedback(null, 'select') } else st.selected = null
  invalidate()
}

// ---- drag (pointer events: mouse, touch, pen) -------------------------------------------
function startDrag(el, e) {
  const v = view()
  if (!v || !v.legal.length || (e.button !== undefined && e.button > 0)) return
  const from = el.getAttribute('data-sq')
  if (!legalFrom(v, from).length) return
  const sx = e.clientX, sy = e.clientY
  let started = false, ghost = null
  const pieceEl = el.querySelector('.cpiece')
  const onMove = (ev) => {
    if (!started && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return
    if (!started) {
      started = true
      st.selected = from
      st.drag = from
      ghost = document.createElement('div')
      ghost.className = 'chess-ghost'
      const r = el.getBoundingClientRect()
      ghost.style.width = ghost.style.height = `${r.width * 1.15}px`
      ghost.innerHTML = pieceEl?.innerHTML ?? ''
      document.body.appendChild(ghost)
      invalidate()
    }
    ev.preventDefault()
    ghost.style.transform = `translate(${ev.clientX}px, ${ev.clientY}px) translate(-50%, -62%)`
    document.querySelectorAll('.csq.is-over').forEach((x) => x.classList.remove('is-over'))
    document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.csq')?.classList.add('is-over')
  }
  const onUp = (ev) => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onUp)
    if (!started) return
    st.justDragged = Date.now()
    ghost?.remove()
    document.querySelectorAll('.csq.is-over').forEach((x) => x.classList.remove('is-over'))
    st.drag = null
    const to = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.csq')?.getAttribute('data-sq')
    if (!to || to === from || !tryMoveSync(from, to)) invalidate()
  }
  window.addEventListener('pointermove', onMove, { passive: false })
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onUp)
}
function tryMoveSync(from, to) {
  const v = view()
  if (!v.legal.some((m) => m.slice(0, 4) === from + to)) return false
  tryMove(from, to)
  return true
}

// ---- clocks ----------------------------------------------------------------------------
function clockMs(v, e, color) {
  if (!v.clock) return null
  let ms = v.clock[color]
  if (v.clockRunning && v.turnColor === color) ms -= Date.now() - e.serverNow
  return Math.max(0, ms)
}
const fmtClock = (ms) => {
  const s = Math.ceil(ms / 1000)
  if (ms < 10000) return `${Math.floor(ms / 1000)}.${Math.floor((ms % 1000) / 100)}`
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function material(captured) { return captured.reduce((a, p) => a + VALUE[p.toLowerCase()], 0) }

export const ChessBoard = {
  reset() { Object.assign(st, { selected: null, promo: null, drag: null, anim: null, lastPly: -1, flipped: false }) },
  onEvent(e) {
    const p = e.payload
    if (e.name === 'move_made') {
      feedback(p.captured ? 'capture' : 'place', p.captured ? 'capture' : 'select')
      if (p.check) setTimeout(() => feedback('invalid'), 120)
      st.anim = { from: p.from, to: p.to, at: Date.now(), castle: p.castle ? p.to : null }
      if (p.captured) {
        setTimeout(() => {
          const el = document.querySelector(`.csq[data-sq="${p.to}"]`)
          if (el) { const b = el.getBoundingClientRect(); burst(b.x + b.width / 2, b.y + b.height / 2, ['#fde047', '#f97316', '#ffffff']) }
        }, 180)
      }
      st.selected = null
    }
    if (e.name === 'draw_offered') feedback('join')
    if (e.name === 'draw_declined') feedback('skip')
    if (e.name === 'move_undone') { feedback('card_flip'); st.selected = null }
    if (e.name === 'game_over') feedback(p.winner ? 'complete' : 'round_end')
    invalidate()
  },
  keydown(e) {
    if (e.key === 'Escape' && (st.selected || st.promo)) { st.selected = null; st.promo = null; invalidate(); return true }
    if (e.key.toLowerCase() === 'f') { st.flipped = !st.flipped; invalidate(); return true }
  },
  render(e, room) {
    const v = e.game
    const theme = BOARD_THEMES[S().gameThemes.chess] ?? BOARD_THEMES['Classic Wood']
    if (v.clockRunning || v.thinking) st.tick ??= setInterval(() => { const g = view(); if (R().state?.gameType === 'chess' && (g?.clockRunning || g?.thinking)) invalidate(); else { clearInterval(st.tick); st.tick = null } }, 200)
    const bottom = orientation(v, room)
    const top = bottom === 'w' ? 'b' : 'w'
    const seatOf = (c) => v.seats.find((s) => v.colors[s.id] === c)
    const order = bottom === 'w' ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7]
    const filesOrder = bottom === 'w' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0]
    const targets = st.selected ? legalFrom(v, st.selected).map((m) => m.slice(2, 4)) : []
    const kingSq = v.check ? sqName(v.board.indexOf(v.turnColor === 'w' ? 'K' : 'k')) : null
    const coords = S().chessCoords
    const hints = S().showHints
    const scale = motionScale()
    // animate the last move from its origin square (FLIP-style offset in board cells)
    const anim = st.anim && Date.now() - st.anim.at < 400 && scale ? st.anim : null
    const cellXY = (n) => { const f = FILES.indexOf(n[0]); const r = Number(n[1]) - 1; return [filesOrder.indexOf(f), order.indexOf(r)] }
    const off = (to) => {
      if (!anim || anim.to !== to) return ''
      const [fx, fy] = cellXY(anim.from); const [tx, ty] = cellXY(anim.to)
      return `--dx:${(fx - tx) * 100}%;--dy:${(fy - ty) * 100}%`
    }
    let squares = ''
    for (const r of order) {
      for (const f of filesOrder) {
        const i = r * 8 + f
        const n = sqName(i)
        const p = v.board[i]
        const light = (r + f) % 2 === 1
        const isLast = v.lastMove && (v.lastMove.from === n || v.lastMove.to === n)
        const isTarget = targets.includes(n)
        const canPick = p && v.legal.some((m) => m.startsWith(n))
        squares += `<div class="${cx('csq', light ? 'is-light' : 'is-dark', isLast && 'is-last', st.selected === n && 'is-sel', isTarget && 'is-target', isTarget && p && 'is-capture', kingSq === n && 'is-check', canPick && 'can-pick')}" data-sq="${n}" data-click="ch.sq" data-v='"${n}"' ${canPick ? 'data-pointerdown="ch.down"' : ''} role="gridcell" aria-label="${n}${p ? ` ${p}` : ''}">`
          + (coords && f === filesOrder[0] ? `<span class="crank">${r + 1}</span>` : '')
          + (coords && r === order[7] ? `<span class="cfile">${FILES[f]}</span>` : '')
          + (p ? `<span class="${cx('cpiece', st.drag === n && 'is-dragging', anim?.to === n && 'is-moving')}" style="${off(n)}">${pieceSvg(p)}</span>` : '')
          + (isTarget && hints ? '<span class="cdot"></span>' : '')
          + '</div>'
      }
    }
    const player = (color, pos) => {
      const s = seatOf(color)
      if (!s) return ''
      const active = v.turnColor === color && !v.finished
      const caps = v.captured[color] ?? []
      const diff = material(caps) - material(v.captured[color === 'w' ? 'b' : 'w'] ?? [])
      const ms = clockMs(v, e, color)
      const you = e.controlledSeats.includes(s.id) && e.controlledSeats.length === 1
      return html`<div class="${cx('chess-player', pos, active && 'is-active')}" data-key="cp-${color}-${pos}">
        <span class="rel">${avatar(s.avatar, 40, { ring: active })}${reactionBubble({ seatIds: [s.id] })}</span>
        <div class="cp-info"><div class="cp-name"><span class="cp-dot ${color === 'w' ? 'is-w' : 'is-b'}"></span>${s.name}${you ? ' (you)' : ''}${active && s.isBot && v.thinking ? html`<span class="cp-think">thinking<span class="dots"><i></i><i></i><i></i></span></span>` : ''}</div>
          <div class="cp-caps">${raw(caps.slice().sort((a, b) => VALUE[b.toLowerCase()] - VALUE[a.toLowerCase()]).map((p) => pieceSvg(p, 18)).join(''))}${diff > 0 ? html`<span class="cp-diff">+${diff}</span>` : ''}</div></div>
        ${ms !== null ? html`<div class="${cx('cp-clock', active && 'is-running', ms < 20000 && 'is-low')}" role="timer">${fmtClock(ms)}</div>` : ''}
      </div>`
    }
    const myTurn = v.legal.length > 0 && !v.finished
    const offerFrom = v.drawOffer ? v.seats.find((s) => s.id === v.drawOffer) : null
    const offerToMe = v.drawOffer && !e.controlledSeats.includes(v.drawOffer) && e.controlledSeats.length > 0
    const status = v.finished ? html`<b>${v.result?.winner ? `${v.result.winner === 'w' ? 'White' : 'Black'} wins` : 'Draw'}</b> · ${v.result?.reason}`
      : v.spectator ? html`${raw(icon('eye', 15))} Watching · ${v.turnColor === 'w' ? 'White' : 'Black'} to move`
      : myTurn ? html`<b>${room.mode === 'local' ? `${seatOf(v.turnColor)?.name}, your move` : 'Your move'}</b>${v.check ? html` · <span class="text-bad bold">Check!</span>` : ''}`
      : html`${seatOf(v.turnColor)?.name} to move${v.check ? ' · check' : ''}`
    const pairs = []
    for (let i = 0; i < v.moves.length; i += 2) pairs.push([v.moves[i], v.moves[i + 1]])
    const promoPieces = st.promo ? ['q', 'r', 'b', 'n'].map((x) => (st.promo.color === 'w' ? x.toUpperCase() : x)) : []
    const watchers = room.spectators?.length ?? 0
    return html`<div class="chess-stage" style="--light:${theme.light};--dark:${theme.dark};--frame:${theme.frame};--hl:${theme.hl}">
      <div class="chess-layout">
        <div class="chess-board-col">
          ${player(top, 'top')}
          <div class="chess-board-wrap">
            <div class="chess-board" role="grid" aria-label="Chess board">${raw(squares)}</div>
            ${st.promo ? html`<div class="promo-pick pop-in" role="dialog" aria-label="Promote pawn">${promoPieces.map((p) => html`<button class="promo-opt" data-click="ch.promo" data-v="${JSON.stringify(p.toLowerCase())}" aria-label="Promote to ${p}">${raw(pieceSvg(p))}</button>`)}<button class="promo-x" data-click="ch.promoCancel" aria-label="Cancel">${raw(icon('x', 16))}</button></div>` : ''}
          </div>
          ${player(bottom, 'bottom')}
        </div>
        <aside class="chess-side">
          <div class="chess-side-players">${player(top, 'side')}${player(bottom, 'side')}</div>
          <div class="chess-status">${status}</div>
          ${offerFrom ? html`<div class="draw-offer pop-in">${raw(icon('handshake', 18))}<span>${offerToMe ? `${offerFrom.name} offers a draw` : 'Draw offered'}</span>
            ${offerToMe ? html`${btn({ size: 'sm', variant: 'good', label: 'Accept', click: 'ch.act', v: 'accept_draw' })}${btn({ size: 'sm', variant: 'secondary', label: 'Decline', click: 'ch.act', v: 'decline_draw' })}` : ''}</div>` : ''}
          <div class="move-list" data-key="ml">${pairs.length === 0 ? html`<p class="small soft">No moves yet. ${v.spectator ? '' : 'White starts.'}</p>` : ''}
            <ol>${pairs.map(([w, b], i) => html`<li class="${i === pairs.length - 1 ? 'is-last' : ''}"><span class="mv-n">${i + 1}.</span><span class="mv">${w}</span><span class="mv">${b ?? ''}</span></li>`)}</ol></div>
          <div class="chess-actions">
            ${btn({ size: 'sm', variant: 'secondary', icon: 'refresh-cw', label: 'Flip', click: 'ch.flip', title: 'Flip board (F)' })}
            ${!v.spectator && !v.finished ? html`
              ${v.canUndo ? btn({ size: 'sm', variant: 'secondary', icon: 'undo-2', label: 'Undo', click: 'ch.act', v: 'undo' }) : ''}
              ${room.mode !== 'local' ? btn({ size: 'sm', variant: 'secondary', icon: 'handshake', label: 'Draw', click: 'ch.act', v: 'offer_draw', disabled: !!v.drawOffer }) : ''}
              ${btn({ size: 'sm', variant: 'danger', icon: 'flag', label: 'Resign', click: 'ch.resign' })}` : ''}
          </div>
          ${room.mode === 'online' ? html`<p class="watchers">${raw(icon('eye', 14))} ${watchers} watching · room <span class="mono">${room.code}</span></p>` : ''}
        </aside>
      </div>
    </div>`
  },
}

on({
  'ch.sq': (el) => clickSquare(JSON.parse(el.dataset.v)),
  'ch.down': (el, e) => startDrag(el, e),
  'ch.promo': (el) => { const p = st.promo; if (p) send(p.from + p.to + JSON.parse(el.dataset.v)) },
  'ch.promoCancel': () => { st.promo = null; invalidate() },
  'ch.flip': () => { st.flipped = !st.flipped; feedback('click'); invalidate() },
  'ch.act': (el) => sendAction({ type: JSON.parse(el.dataset.v) }, env().controlledSeats.find((s) => env().turn.includes(s)) ?? env().controlledSeats[0]),
  'ch.resign': () => confirmDialog({ title: 'Resign this game?', danger: true, confirm: 'Resign', cancel: 'Keep playing', body: 'Your opponent wins the game.',
    onConfirm: () => { const e = env(); const seat = R().room?.mode === 'local' ? e.turn[0] : e.controlledSeats[0]; sendAction({ type: 'resign' }, seat) } }),
})
