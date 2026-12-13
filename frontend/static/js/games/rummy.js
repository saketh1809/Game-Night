/**
 * 13-card Rummy table, laid out like Rummy Royale: oval felt table with avatar seats,
 * a wild-joker flip card, closed deck + open pile in a red/gold box, a player zone with a
 * Draw → Arrange → Discard stepper, a live validation strip, the hand rack with coloured
 * label bars under each group, and one action bar. Every validity badge and point total
 * comes from the server (`you.groupKinds`, `you.declare`, `you.currentPoints`).
 */
import { html, raw, on, cx } from '../core/dom.js'
import { R, sendAction } from '../state/room.js'
import { feedback } from '../lib/feedback.js'
import { celebrate } from '../lib/confetti.js'
import { invalidate } from '../core/store.js'
import { navigate } from '../core/router.js'
import { ui } from '../state/ui.js'
import { S } from '../state/settings.js'
import { dissolve, fromServer, isPermutation, move, sortBySuit, toServer, ungroup } from './rummyLayout.js'

const SYM = { H: '♥', D: '♦', C: '♣', S: '♠' }
const SUIT_NAME = { H: 'Hearts', D: 'Diamonds', C: 'Clubs', S: 'Spades' }
const RANK_NAME = { A: 'Ace', K: 'King', Q: 'Queen', J: 'Jack' }
const GROUP_LABEL = { pure_sequence: 'Pure Sequence', sequence: 'Impure Sequence', set: 'Valid Set', invalid: 'Invalid Group', pending: 'Checking…' }
const GROUP_SHORT = { pure_sequence: 'Pure', sequence: 'Impure', set: 'Set', invalid: 'Invalid', pending: '…' }
const GROUP_OK = (k) => k === 'pure_sequence' || k === 'sequence' || k === 'set'
const GROUP_ICON = (k) => (GROUP_OK(k) ? '✓' : k === 'pending' ? '…' : '✕')
/** Standard pip layouts [x%, y%]; pips in the lower half are drawn upside down. */
const PIPS = (() => {
  const six = [[38, 21], [62, 21], [38, 50], [62, 50], [38, 79], [62, 79]]
  return {
    2: [[50, 20], [50, 80]], 3: [[50, 20], [50, 50], [50, 80]], 4: [[38, 21], [62, 21], [38, 79], [62, 79]],
    5: [[38, 21], [62, 21], [50, 50], [38, 79], [62, 79]], 6: six, 7: [...six, [50, 35]], 8: [...six, [50, 35], [50, 65]],
    9: [[38, 17], [62, 17], [38, 39], [62, 39], [50, 50], [38, 61], [62, 61], [38, 83], [62, 83]],
    10: [[38, 17], [62, 17], [50, 28], [38, 39], [62, 39], [38, 61], [62, 61], [50, 72], [38, 83], [62, 83]],
  }
})()

/** A playing card as an HTML string (real pip layouts, framed faces, joker art). */
export function playingCard(card, cls = '') {
  if (!card) return `<div class="rr-pcard rr-back ${cls}" aria-label="Face-down card"></div>`
  if (card.isPrintedJoker) {
    return `<div class="rr-pcard rr-joker ${cls}" aria-label="Printed joker"><span class="rr-idx rr-tl"><b>★</b></span>
      <span class="rr-art rr-joker-art"><em>★</em><u>JOKER</u></span><span class="rr-idx rr-br"><b>★</b></span></div>`
  }
  const sym = SYM[card.suit]
  const red = card.suit === 'H' || card.suit === 'D'
  const face = card.rank === 'J' || card.rank === 'Q' || card.rank === 'K'
  let centre
  if (face) centre = `<span class="rr-art rr-face"><em>${card.rank}</em><i>${sym}</i></span>`
  else if (card.rank === 'A') centre = `<span class="rr-art rr-ace">${sym}</span>`
  else centre = `<span class="rr-pips">${(PIPS[card.rank] || []).map(([x, y]) => `<i class="rr-pip${y > 50 ? ' rr-pip-inv' : ''}" style="left:${x}%;top:${y}%">${sym}</i>`).join('')}</span>`
  const label = `${RANK_NAME[card.rank] || card.rank} of ${SUIT_NAME[card.suit]}${card.isWildJoker ? ' (wild joker)' : ''}`
  return `<div class="${cx('rr-pcard', red && 'rr-red', card.rank === '10' && 'rr-ten', card.isWildJoker && 'rr-is-wild', cls)}" aria-label="${label}">
    <span class="rr-idx rr-tl"><b>${card.rank}</b><i>${sym}</i></span>${centre}<span class="rr-idx rr-br"><b>${card.rank}</b><i>${sym}</i></span>
    ${card.isWildJoker ? '<span class="rr-wild-tag">WILD</span>' : ''}</div>`
}
const cardLabel = (c) => (!c ? 'a card' : c.isPrintedJoker ? 'Joker' : `${c.rank}${SYM[c.suit]}`)

function avatarImg(index, size) {
  const i = Number(index) || 0
  const n = i >= 12 && i < 17 ? i - 11 : ((i % 5) + 5) % 5 + 1
  return html`<div class="rr-avatar" style="width:${size}px;height:${size}px"><img src="/static/img/rummy/av-${n}.webp" alt="" draggable="false"></div>`
}

const st = {
  layout: { groups: [], loose: [] }, selected: [], drag: null, busy: false, feed: [], pending: 0, handKey: '',
  dealAt: 0, justDragged: 0, handH: 0, newCardId: null, modal: null, resultClosed: null, banner: null, tick: null, resizeBound: false,
}

function view() { return R().state?.game }
function you() { return view()?.you ?? null }
const nameOf = (id) => view()?.players.find((p) => p.id === id)?.name ?? 'Someone'
const myTurn = () => { const v = view(); const y = you(); return !!y && v?.phase === 'playing' && v.currentPlayerId === y.id && y.status === 'active' }
const canArrange = () => { const v = view(); const y = you(); return !!y && (v?.phase === 'playing' || v?.phase === 'arranging') && y.status !== 'dropped' && y.hand.length > 0 }

function feed(text, kind = '') { st.feed = [{ text, kind, at: Date.now() }, ...st.feed].slice(0, 4) }
function banner(title, sub, cls = '') {
  st.banner = { title, sub, cls, at: Date.now() }
  setTimeout(() => { if (st.banner && Date.now() - st.banner.at >= 1900) { st.banner = null; invalidate() } }, 2000)
}

async function commit(next) {
  const y = you()
  if (!y || !isPermutation(next, y.hand)) return
  st.layout = next
  st.pending++
  invalidate()
  await sendAction({ type: 'rearrange', ...toServer(next) })
  st.pending--
}
async function act(a) {
  st.busy = true
  invalidate()
  const r = await sendAction(a)
  st.busy = false
  invalidate()
  return r
}
function draw(source) { if (myTurn() && !you()?.hasDrawn && !st.busy) act({ type: 'draw', source }) }
async function discard(id) { const r = await act({ type: 'discard', cardId: id }); if (r.ok) { st.selected = []; invalidate() } }
function finishCard() {
  const y = you()
  if (!y) return null
  return st.selected.length === 1 && y.declare.finishIds.includes(st.selected[0]) ? st.selected[0] : y.declare.finishIds[0] ?? null
}
function declare() {
  const finish = finishCard()
  if (!finish) return
  st.modal = null
  const groups = st.layout.groups.map((g) => g.filter((x) => x !== finish)).filter((g) => g.length)
  const rest = st.layout.loose.filter((x) => x !== finish)
  act({ type: 'declare', finishCardId: finish, groups: rest.length ? [...groups, rest] : groups })
}

// ---- drag & drop (pointer events: mouse, touch and pen) --------------------------------
function startDrag(el, e) {
  if (!canArrange() || (e.button !== undefined && e.button > 0)) return
  const id = el.getAttribute('data-card')
  const sx = e.clientX, sy = e.clientY
  let started = false
  let ghost = null
  const ids = st.selected.includes(id) ? [...st.selected] : [id]
  const byId = Object.fromEntries(you().hand.map((c) => [c.id, c]))
  const onMove = (ev) => {
    if (!started && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 8) return
    if (!started) {
      started = true
      st.drag = { ids }
      ghost = document.createElement('div')
      ghost.className = 'rr rr-drag-ghost'
      const cw = getComputedStyle(el).getPropertyValue('--cw') || '64px'
      ghost.style.setProperty('--cw', cw)
      ghost.innerHTML = playingCard(byId[ids[0]]) + (ids.length > 1 ? `<span class="rr-drag-count">${ids.length}</span>` : '')
      document.body.appendChild(ghost)
      feedback(null, 'select')
      invalidate()
    }
    ev.preventDefault()
    ghost.style.transform = `translate(${ev.clientX}px, ${ev.clientY}px) translate(-50%, -60%) rotate(${Math.max(-12, Math.min(12, (ev.clientX - sx) / 20))}deg)`
    const over = document.elementFromPoint(ev.clientX, ev.clientY)
    document.querySelectorAll('.rr-dz-over').forEach((z) => z.classList.remove('rr-dz-over'))
    over?.closest('[data-zone], [data-drop="discard"]')?.classList.add('rr-dz-over')
  }
  const onUp = (ev) => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onUp)
    if (!started) return
    st.justDragged = Date.now()
    ghost?.remove()
    document.querySelectorAll('.rr-dz-over').forEach((z) => z.classList.remove('rr-dz-over'))
    st.drag = null
    const target = document.elementFromPoint(ev.clientX, ev.clientY)
    if (target?.closest('[data-drop="discard"]') && ids.length === 1 && myTurn() && you()?.hasDrawn) { discard(ids[0]); return }
    const zone = target?.closest('[data-zone]')
    if (!zone) { invalidate(); return }
    const zv = zone.getAttribute('data-zone')
    const tgt = zv === 'new' ? 'new' : Number(zv)
    const cardEl = target.closest('[data-card]')
    const list = tgt === 'new' ? [] : tgt === -1 ? st.layout.loose : st.layout.groups[tgt] ?? []
    let at
    if (cardEl) {
      const idx = list.indexOf(cardEl.getAttribute('data-card'))
      const r = cardEl.getBoundingClientRect()
      at = idx + (ev.clientX > r.left + r.width / 2 ? 1 : 0)
    }
    feedback('click')
    commit(move(st.layout, ids, tgt, at))
    st.selected = []
  }
  window.addEventListener('pointermove', onMove, { passive: false })
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onUp)
}

/**
 * Hand layout. Each group (and the ungrouped cards) is a block of fanned cards; blocks sit side by side in
 * lines that never wrap, so cards of different blocks can never land on top of each other.
 * Landscape / wide screens: always ONE line with all 13-14 cards (the overlap grows as needed).
 * Portrait phones: one line when the cards stay readable, otherwise two lines split between blocks
 * (the ungrouped block may be split in two). Returns { w, ov, lines: [[block, ...], ...] } where a
 * block is { gi } (group index) or { loose: [from, to] }.
 */
const BLOCK_PAD = 8 // horizontal padding inside a block (both sides)
function blockWidth(n, w, ov) { return n > 0 ? w + (n - 1) * w * (1 - ov) + BLOCK_PAD : 76 }
function lineWidth(sizes, w, ov, gap) { return sizes.reduce((t, n) => t + blockWidth(n, w, ov), 0) + gap * Math.max(0, sizes.length - 1) }
function rackWidth() {
  const el = document.querySelector('.rr-rack')
  const wpx = el ? el.clientWidth - 8 : 0
  return wpx > 120 ? wpx : Math.min(window.innerWidth, 1600) - (window.innerWidth <= 640 ? 28 : 60)
}
/** Height left for the hand once the table, status row and buttons are laid out (measured after each render). */
function measureHandHeight() {
  const lay = document.querySelector('.rr-table-layout'), rack = document.querySelector('.rr-rack')
  if (!lay || !rack) return
  const h = lay.clientHeight - (lay.scrollHeight - rack.offsetHeight)
  if (h > 0 && Math.abs(h - (st.handH ?? 0)) > 6) { st.handH = h; invalidate() }
}
function fitHand(groups, nLoose) {
  const vw = window.innerWidth, vh = window.innerHeight
  const portrait = vh > vw * 1.05
  const avail = rackWidth()
  const gap = vw < 700 ? 6 : 12
  const short = vh < 520
  const cap = portrait ? Math.max(44, Math.min(74, vh * 0.1, vw * 0.19)) : short ? Math.max(34, Math.min(62, vh * 0.17)) : Math.max(52, Math.min(96, vh * 0.105))
  const minW = portrait ? (vh < 620 ? 34 : 38) : 30
  // card width that lets `lines` rows of cards (plus lift space and label) fit the measured hand height
  const chrome = short ? 27 : 38
  const byHeight = (lines) => (portrait && st.handH ? ((st.handH - 8 - 6 * (lines - 1)) / lines - chrome) / 1.42 : Infinity)
  let maxW = cap
  const best = (sizes, maxOv) => {
    let pick = null
    for (let ov = 0; ov <= maxOv + 1e-9; ov += 0.02) {
      for (let w = Math.floor(maxW); w >= minW; w -= 1) {
        if (lineWidth(sizes, w, ov, gap) <= avail) {
          const score = w * (1 - ov * 0.62)
          if (!pick || score > pick.score) pick = { w, ov: Math.round(ov * 100) / 100, score }
          break
        }
      }
    }
    return pick
  }
  const blocks = [...groups.map((g, gi) => ({ gi, n: g.length })), ...(nLoose || !groups.length ? [{ loose: [0, nLoose], n: nLoose }] : [])]
  maxW = Math.max(minW, Math.min(cap, byHeight(1)))
  const one = best(blocks.map((b) => b.n), portrait ? 0.62 : 0.66)
  const total = groups.reduce((t, g) => t + g.length, 0) + nLoose
  if (!portrait || (one && one.w * (1 - one.ov) >= 26) || total < 8) {
    return one ? { ...one, lines: [blocks] } : { w: minW, ov: 0.66, lines: [blocks] }
  }
  // two lines: try every split between blocks, and inside the ungrouped block
  maxW = Math.max(minW, Math.min(cap, byHeight(2)))
  let pick = null
  const tryLines = (l1, l2) => {
    if (!l1.length || !l2.length) return
    const ov = 0.5
    const f1 = best(l1.map((b) => b.n), ov), f2 = best(l2.map((b) => b.n), ov)
    if (!f1 || !f2) return
    // both lines use the same card size so the hand looks tidy
    const w = Math.min(f1.w, f2.w)
    const o = Math.max(f1.ov, f2.ov)
    const fits = lineWidth(l1.map((b) => b.n), w, o, gap) <= avail && lineWidth(l2.map((b) => b.n), w, o, gap) <= avail
    const r = fits ? { w, ov: o } : f1.score < f2.score ? f1 : f2
    const score = r.w * (1 - r.ov * 0.62)
    if (!pick || score > pick.score + 0.01) pick = { w: r.w, ov: r.ov, score, lines: [l1, l2] }
  }
  for (let i = 1; i < blocks.length; i++) tryLines(blocks.slice(0, i), blocks.slice(i))
  const li = blocks.findIndex((b) => b.loose)
  if (li >= 0 && nLoose >= 2) {
    for (let k = 1; k < nLoose; k++) {
      const a = { loose: [0, k], n: k }, b = { loose: [k, nLoose], n: nLoose - k }
      tryLines([...blocks.slice(0, li), a], [b, ...blocks.slice(li + 1)])
    }
  }
  if (!pick || (one && one.score >= pick.score)) return one ? { ...one, lines: [blocks] } : pick
  return pick
}

function seatStatus(p, v) {
  if (v.phase === 'round_over') return p.id === v.winnerId ? ['Winner', 'won'] : p.status === 'dropped' ? ['Dropped', 'dropped'] : ['Finished', 'idle']
  if (p.status === 'dropped') return ['Dropped', 'dropped']
  if (p.status === 'won') return ['Declared', 'won']
  if (p.status === 'lost') return v.phase === 'arranging' ? ['Arranging', 'idle'] : ['Out', 'dropped']
  if (v.phase === 'arranging') return ['Arranging', 'idle']
  if (p.id === v.currentPlayerId) return [p.isBot ? 'Thinking…' : 'Playing', 'turn']
  return ['Waiting', 'idle']
}

function turnLeft(v) {
  const d = v.phase === 'playing' ? v.turnDeadline : v.phase === 'arranging' ? v.arrangeDeadline : null
  return d ? Math.max(0, (d - Date.now()) / 1000) : null
}

function seat(p, v, pos = '') {
  const [text, kind] = seatStatus(p, v)
  const out = p.status === 'dropped' || (p.status === 'lost' && v.phase !== 'arranging')
  const active = p.id === v.currentPlayerId && v.phase === 'playing'
  const left = active ? turnLeft(v) : null
  const pct = left !== null && v.turnSeconds ? Math.round(Math.min(1, left / v.turnSeconds) * 100) : null
  return html`<div class="${cx('rr-seat', active && 'rr-active-turn', out && 'rr-dropped', p.id === v.winnerId && v.phase !== 'playing' && 'rr-winner')}" data-key="seat-${p.id}" style="${pos}">
    <div class="rr-seat-av" style="${pct !== null ? `--p:${pct}` : ''}">${avatarImg(p.avatar, 62)}${p.isDealer ? html`<span class="rr-dealer-chip" title="Dealer">D</span>` : ''}</div>
    <div class="rr-seat-info">
      <b class="rr-seat-name">${p.name}</b>
      <span class="rr-seat-status rr-st-${kind}">${text}</span>
      <span class="rr-seat-cards" title="Cards in hand"><span class="rr-fan">${Array.from({ length: Math.min(p.cardCount, 9) }, () => raw('<i></i>'))}</span><b>${p.cardCount}</b></span>
      <span class="rr-seat-pts">${p.points} pts</span>
    </div></div>`
}

function describeStatus(v, y) {
  if (!y) {
    if (v.phase === 'round_over') return { text: 'Round over', kind: 'over' }
    return { text: v.phase === 'playing' ? `Watching · ${nameOf(v.currentPlayerId)}'s turn` : 'Watching the table', kind: 'opp' }
  }
  if (v.phase === 'round_over') return { text: 'Round over', kind: 'over' }
  if (v.phase === 'arranging') return { text: v.arrangeNeeded ? `${nameOf(v.winnerId)} declared. Arrange your cards to lower your points` : `${nameOf(v.winnerId)} declared. Scoring…`, kind: 'warn' }
  if (y.status === 'dropped') return { text: 'You dropped. Waiting for the round to end', kind: 'wait' }
  if (y.status === 'lost') return { text: 'You are out of this round', kind: 'wait' }
  if (myTurn()) return y.hasDrawn ? { text: 'Your turn: discard one card', kind: 'you' } : { text: 'Your turn: draw a card', kind: 'you' }
  return { text: `${nameOf(v.currentPlayerId)}'s turn`, kind: 'opp' }
}

function kindOf(y, ids) {
  const k = y.groupKinds.find((g) => g.ids.length === ids.length && g.ids.every((x) => ids.includes(x)))
  return k?.kind ?? (st.pending ? 'pending' : 'invalid')
}

function ruleStatus(v, y, kinds, nLoose) {
  const pure = kinds.filter((k) => k === 'pure_sequence').length
  const seq = pure + kinds.filter((k) => k === 'sequence').length
  const bad = kinds.filter((k) => k === 'invalid').length
  if (y.status === 'dropped') return ['Dropped', 'warning']
  if (pure < 1) return ['Need a pure sequence', 'warning']
  if (seq < 2) return ['Need a 2nd sequence', 'warning']
  if (bad) return ['Fix the invalid group', 'warning']
  if (y.declare?.ready) return ['Ready to declare ✓', 'ready']
  if (nLoose > (y.hand.length === 14 ? 1 : 0)) return [`${nLoose} ungrouped`, 'warning']
  if (v.phase !== 'playing') return ['All groups valid', 'ok']
  return [y.hand.length === 14 ? 'Valid shape' : 'Valid shape. Draw to declare', 'ok']
}

function miniRow(cards, kind) {
  return html`<div class="rr-mini-group">${kind ? html`<span class="rr-badge rr-${kind}"><i>${GROUP_ICON(kind)}</i>${GROUP_LABEL[kind]}</span>` : ''}
    <div class="rr-mini-cards">${cards.map((c) => raw(playingCard(c)))}</div></div>`
}

function declareModal(v, y) {
  const fin = finishCard()
  const byId = Object.fromEntries(y.hand.map((c) => [c.id, c]))
  const rows = st.layout.groups.map((ids) => {
    const rest = ids.filter((id) => id !== fin)
    if (!rest.length) return ''
    return miniRow(rest.map((id) => byId[id]), rest.length === ids.length ? kindOf(y, ids) : null)
  })
  const loose = st.layout.loose.filter((id) => id !== fin)
  return html`<div class="rr-modal-overlay rr-active" data-click="rm.modalBg"><div class="rr-modal-box rr-wide" role="dialog" aria-modal="true" aria-labelledby="rr-declare-title">
    <h3 id="rr-declare-title">Declare your hand?</h3>
    <p class="rr-modal-hint">The server checks this declaration. A wrong declaration costs <b>${v.rules.wrongDeclaration}</b> points.</p>
    <div class="rr-declare-groups-preview">${rows}${loose.length ? miniRow(loose.map((id) => byId[id]), null) : ''}</div>
    <div class="rr-declare-finish"><span>Finishing card</span><div>${raw(playingCard(byId[fin]))}</div></div>
    <div class="rr-modal-actions">
      <button class="rr-act" data-click="rm.closeModal">Not yet</button>
      <button class="rr-act rr-declare" data-click="rm.confirmDeclare">♛ Declare</button>
    </div></div></div>`
}

function dropModal(v, y) {
  const first = (y.turnsTaken || 0) === 0
  return html`<div class="rr-modal-overlay rr-active" data-click="rm.modalBg"><div class="rr-modal-box" role="dialog" aria-modal="true" aria-labelledby="rr-drop-title">
    <h3 id="rr-drop-title">Drop this round?</h3>
    <p>${first ? html`First drop: you will score <b>${v.rules.firstDrop}</b> points this round.` : html`Middle drop: you will score <b>${v.rules.middleDrop}</b> points this round.`}</p>
    <div class="rr-modal-actions">
      <button class="rr-act" data-click="rm.closeModal">Keep playing</button>
      <button class="rr-act rr-danger" data-click="rm.confirmDrop">Drop</button>
    </div></div></div>`
}

function resultModal(v, y, room) {
  const res = v.roundResult ?? {}
  const winner = v.players.find((p) => p.id === (res.winnerId ?? v.winnerId))
  const youWon = !!winner && winner.id === y?.id
  const isHost = room.hostId === room.you
  const deltas = res.deltas ?? {}
  const rows = [...v.players].sort((a, b) => (a.id === winner?.id ? -1 : b.id === winner?.id ? 1 : (deltas[a.id] ?? 0) - (deltas[b.id] ?? 0)))
  return html`<div class="rr-modal-overlay rr-active"><div class="rr-modal-box rr-result" role="dialog" aria-modal="true" aria-labelledby="rr-result-title">
    <div class="${cx('rr-result-header', youWon ? 'rr-win' : 'rr-lose')}">
      <div class="rr-trophy">${youWon ? '🏆' : '♛'}</div>
      <h2 id="rr-result-title">${winner ? (youWon ? 'You win the round!' : `${winner.name} wins the round`) : 'Round over'}</h2>
      <p class="rr-result-sub">${res.reason === 'last_standing' ? 'Everyone else dropped.' : winner ? 'Valid declaration.' : ''} Round ${v.roundNumber} · lower total is better</p>
    </div>
    <div class="rr-result-body">${rows.map((p) => {
      const hand = v.allHands?.[p.id] ?? []
      const byId = Object.fromEntries(hand.map((c) => [c.id, c]))
      const used = new Set()
      const groups = (v.allGroups?.[p.id] ?? []).map((ids) => ids.filter((id) => byId[id])).filter((g) => g.length >= 2)
      groups.forEach((g) => g.forEach((id) => used.add(id)))
      const rest = hand.filter((c) => !used.has(c.id))
      const stt = v.allStats?.[p.id] ?? { pure: 0, impure: 0, sets: 0 }
      const won = p.id === winner?.id
      const delta = deltas[p.id]
      return html`<div class="${cx('rr-result-row', won && 'rr-winner')}">
        <div class="rr-rr-head">${avatarImg(p.avatar, 32)}<b>${p.name}${p.id === y?.id ? ' (you)' : ''}</b>
          <span class="rr-rr-tag">${won ? 'Winner' : p.status === 'dropped' ? 'Dropped' : ''}</span>
          <span class="rr-rr-score"><em>${won ? '0' : delta !== undefined ? `+${delta}` : p.points}</em><small>pts · Total ${p.points}</small></span></div>
        <div class="rr-rr-stats"><span class="${cx('rr-st rr-pure', stt.pure && 'rr-on')}">Pure seq <b>${stt.pure}</b></span><span class="${cx('rr-st rr-imp', stt.impure && 'rr-on')}">Impure seq <b>${stt.impure}</b></span><span class="${cx('rr-st rr-set', stt.sets && 'rr-on')}">Sets <b>${stt.sets}</b></span></div>
        ${hand.length ? html`<div class="rr-rr-cards">${groups.map((g) => html`<div class="rr-rr-group">${g.map((id) => raw(playingCard(byId[id])))}</div>`)}${rest.length ? html`<div class="rr-rr-group rr-rr-loose">${rest.map((c) => raw(playingCard(c)))}</div>` : ''}</div>` : ''}
      </div>`
    })}</div>
    ${!isHost && !room.spectating ? html`<p class="rr-result-wait">Waiting for the host to start the next round…</p>` : ''}
    <div class="rr-modal-actions">
      <button class="rr-act" data-click="rm.leaveTable">Leave table</button>
      ${isHost ? html`<button class="rr-act rr-declare" data-click="rm.nextRound" ${st.busy ? raw('disabled') : ''}>Next round ➜</button>` : html`<button class="rr-act" data-click="rm.hideResult">View table</button>`}
    </div></div></div>`
}

export const RummyBoard = {
  /** Round and joker chips shown in the page header. */
  headerExtra(env) {
    const v = env?.game
    if (!v) return ''
    return html`<span class="rr-head-chips"><span class="rr-hchip">Round <b>${v.roundNumber || 1}</b></span><span class="rr-hchip hide-mobile">${v.jokerMode === 'closed' ? 'Closed' : 'Open'} joker</span></span>`
  },
  reset() { Object.assign(st, { layout: { groups: [], loose: [] }, selected: [], feed: [], handKey: '', pending: 0, modal: null, resultClosed: null, banner: null, newCardId: null }) },
  onEvent(e) {
    const p = e.payload
    const sid = p.seatId
    const me = you()?.id
    const kind = sid === me ? 'me' : 'opp'
    if (e.name === 'card_drawn') {
      feedback('draw', sid === me ? 'select' : undefined)
      feed(`${sid === me ? 'You' : nameOf(sid)} drew from the ${p.source === 'open' ? 'open pile' : 'closed deck'}`, kind)
      if (sid === me && p.card) { st.newCardId = p.card.id; setTimeout(() => { st.newCardId = null; invalidate() }, 1600) }
    }
    if (e.name === 'card_discarded') { feedback('discard'); feed(`${sid === me ? 'You' : nameOf(sid)} discarded ${cardLabel(p.card)}`, kind) }
    if (e.name === 'player_dropped') feed(`${nameOf(sid)} dropped${p.left ? ' (left)' : ''}`, kind)
    if (e.name === 'player_declared') {
      feedback(p.valid ? 'declare' : 'invalid')
      feed(`${nameOf(sid)} ${p.valid ? 'declared!' : 'made a wrong declaration'}`, kind)
      if (p.valid) banner(sid === me ? 'Rummy!' : `${nameOf(sid)} declares`, sid === me ? 'Valid declaration' : 'Arrange your cards to lower your points', 'rr-declare')
      if (p.valid && sid === me) celebrate('small')
    }
    if (e.name === 'joker_revealed') {
      feed(`${nameOf(sid)} showed the joker`, kind)
      banner('Joker revealed', p.wildRank === 'JOKER' ? 'No wild rank this round' : `Every ${p.wildRank} is a wild joker`)
    }
    if (e.name === 'round_started') {
      feedback('shuffle'); setTimeout(() => feedback('deal'), 500)
      st.feed = []; st.dealAt = Date.now(); st.resultClosed = null; st.modal = null
      banner(`Round ${p.round}`, 'Cards dealt. Good luck!')
      setTimeout(invalidate, 1600)
    }
    if (e.name === 'auto_action') feed(`${nameOf(sid)} ran out of time${p.kind === 'dropped' ? ' and dropped' : ''}`, kind)
    invalidate()
  },
  keydown(e) {
    if (!you()) return
    const k = e.key.toLowerCase()
    if (e.key === 'Escape' && st.modal) { st.modal = null; invalidate(); return true }
    if (k === 'd' && myTurn() && !you().hasDrawn) { draw('closed'); return true }
    if (k === 'o' && myTurn() && !you().hasDrawn) { draw('open'); return true }
    if (k === 's' && canArrange()) { commit(sortBySuit(you().hand, st.layout)); st.selected = []; return true }
    if (k === 'g' && canArrange() && st.selected.length >= 2) { commit(move(st.layout, st.selected, 'new')); st.selected = []; return true }
    if (e.key === 'Escape' && st.selected.length) { st.selected = []; invalidate(); return true }
  },
  render(env, room) {
    const v = env.game
    const y = v.you ?? null
    if (!st.tick) st.tick = setInterval(() => { const g = view(); if (g && g.phase !== 'round_over' && document.querySelector('.rr')) invalidate() }, 1000)
    if (!st.resizeBound) { st.resizeBound = true; addEventListener('resize', () => { if (document.querySelector('.rr')) invalidate() }) }
    const hand = y?.hand ?? []
    const byId = Object.fromEntries(hand.map((c) => [c.id, c]))
    // adopt the server arrangement unless a local change is in flight
    const hk = y ? JSON.stringify([hand.map((c) => c.id), y.groups]) : ''
    if (y && st.pending === 0 && hk !== st.handKey) {
      st.handKey = hk
      st.layout = fromServer(hand, y.groups)
      st.selected = st.selected.filter((id) => byId[id])
    }
    const { groups, loose } = st.layout
    const turn = myTurn()
    const arrange = canArrange()
    const hasDrawn = !!y?.hasDrawn
    const sel = st.selected
    const meIdx = v.players.findIndex((p) => p.id === y?.id)
    const opponents = meIdx >= 0 ? [...v.players.slice(meIdx + 1), ...v.players.slice(0, meIdx)] : v.players
    // opponents spread clockwise around the rim, from your left, over the top, to your right
    const n = opponents.length
    const ring = opponents.map((p, i) => {
      const a = (n === 1 ? 90 : 190 - (200 * i) / (n - 1)) * Math.PI / 180
      return seat(p, v, `--x:${(50 + 45 * Math.cos(a)).toFixed(1)}%;--y:${(54 - 34 * Math.sin(a)).toFixed(1)}%`)
    })
    const status = describeStatus(v, y)
    const left = turnLeft(v)
    const fit = fitHand(groups, loose.length)
    const short = window.innerHeight < 520 && window.innerWidth > window.innerHeight
    requestAnimationFrame(measureHandHeight)
    const dealing = Date.now() - st.dealAt < 1500
    const kinds = y ? groups.map((g) => kindOf(y, g)) : []
    const pure = kinds.filter((k) => k === 'pure_sequence').length
    const seqs = pure + kinds.filter((k) => k === 'sequence').length
    const sets = kinds.filter((k) => k === 'set').length
    const bad = kinds.filter((k) => k === 'invalid').length
    const [ruleText, ruleCls] = y ? ruleStatus(v, y, kinds, loose.length) : ['', '']
    const groupedIds = new Set(groups.flat())
    const canDraw = turn && !hasDrawn && !st.busy
    const closedHidden = v.jokerMode === 'closed' && !v.wildRevealed
    const showResult = v.phase === 'round_over' && st.resultClosed !== `${v.roundNumber}`
    let di = 0
    const cardEl = (id) => {
      const c = byId[id]
      if (!c) return ''
      const i = di++
      return html`<div class="${cx('rr-hcard', sel.includes(id) && 'rr-selected', st.drag?.ids.includes(id) && 'rr-drag-origin', st.newCardId === id && 'rr-just-drawn', dealing && 'rr-deal-in')}"
        data-card="${id}" data-key="hc-${id}" role="button" tabindex="0" aria-pressed="${String(sel.includes(id))}"
        data-pointerdown="rm.down" data-click="rm.toggle" style="${dealing ? `animation-delay:${i * 45}ms` : ''}">${raw(playingCard(c))}</div>`
    }
    const stepCls = (n) => (!turn ? '' : !hasDrawn ? (n === 1 ? 'rr-now' : '') : n === 1 ? 'rr-done' : n === 3 ? 'rr-now' : 'rr-opt')
    let hint = ''
    if (v.phase === 'arranging') hint = 'Group your cards before the timer ends. It lowers your points.'
    else if (turn && !hasDrawn) hint = 'Tap the closed deck or the open pile to draw.'
    else if (turn) hint = 'Arrange your 14 cards, then discard one (or declare).'
    else if (v.phase === 'playing' && y?.status === 'active') hint = 'Not your turn. You can still arrange your cards.'

    return html`<div class="${cx('rr', !y && 'rr-spectating')}" data-table="${S().gameThemes.rummy ?? 'Emerald'}">
      <main class="rr-table-layout">
        <div class="rr-rail"><div class="rr-felt" data-count="${opponents.length}">
          <div class="rr-seats rr-seats-ring">${ring}</div>
          <div class="rr-board">
            <div class="rr-wild-block">
              <span class="rr-board-label">Wild Joker</span>
              <div class="${cx('rr-flip', v.wildRevealed && 'rr-revealed')}"><div class="rr-flip-inner">
                <div class="rr-flip-face rr-flip-back"></div>
                <div class="rr-flip-face rr-flip-front">${v.wildIndicator ? raw(playingCard(v.wildIndicator)) : ''}</div>
              </div></div>
              <span class="rr-wild-rank">${!v.wildRevealed ? 'Hidden: show a pure sequence' : v.wildRank === 'JOKER' ? 'No wild rank' : `All ${v.wildRank}s are wild`}</span>
            </div>
            <div class="rr-piles">
              <div class="rr-pile-block">
                <span class="rr-board-label">Closed Deck</span>
                <button class="${cx('rr-closed-deck rr-pile-btn', canDraw && 'rr-can-act')}" data-click="rm.drawClosed" aria-label="Draw from the closed deck">
                  <span class="rr-stack rr-s3"></span><span class="rr-stack rr-s2"></span><span class="rr-stack rr-s1"></span>
                  <span class="rr-pcard rr-back rr-top"></span>
                </button>
              </div>
              <div class="rr-pile-block">
                <span class="rr-board-label">Open Pile</span>
                <button class="${cx('rr-open-pile rr-pile-btn', canDraw && v.openCard && 'rr-can-act', turn && hasDrawn && sel.length === 1 && 'rr-can-discard')}" data-drop="discard" data-click="rm.open" aria-label="${v.openCard ? `Open pile, ${cardLabel(v.openCard)}` : 'Open pile (empty)'}">
                  ${v.openCard ? html`<span class="rr-edge rr-e1"></span><span class="rr-edge rr-e2"></span><span class="rr-land-bounce" data-key="open-${v.openCard.id}" style="position:absolute;inset:0">${raw(playingCard(v.openCard, 'rr-top'))}</span>` : html`<span class="rr-pile-empty">Empty</span>`}
                </button>
              </div>
            </div>
            <div class="rr-feed" aria-live="polite">${st.feed.map((f) => html`<div class="rr-feed-item rr-${f.kind}" data-key="feed-${f.at}">${f.text}</div>`)}</div>
          </div>
        </div></div>

        <section class="${cx('rr-player-zone', turn && 'rr-my-turn')}">
          ${!(y && hand.length > 0) ? html`<div class="rr-pz-top">
          <div class="rr-status-pill rr-${status.kind}" role="status" aria-live="polite">
            <span class="rr-sp-dot"></span><span class="rr-status-text" title="${status.text}">${status.text}</span>
            ${left !== null ? html`<span class="${cx('rr-turn-timer', left <= 10 && 'rr-urgent')}"> · ${Math.ceil(left)}s</span>` : ''}
          </div>
          </div>` : ''}
          <div class="rr-spectate-bar">👁 <b>Watching</b> this table.</div>
          ${y && hand.length === 0 && v.phase !== 'round_over' ? html`<div class="rr-spectate-bar" style="display:flex">You are out of this round (${y.status}). The next round starts when the host continues.</div>` : ''}
          ${y && hand.length > 0 ? html`
          <div class="rr-pz-head">
            <div class="rr-you-chip"><div class="rr-you-avatar">${avatarImg(y.avatar, 40)}</div>
              <div class="rr-you-meta"><b>${y.name}</b><small>Total ${y.points} pts</small></div></div>
            <ol class="rr-stepper" aria-label="Turn steps">
              <li class="${stepCls(1)}"><i>1</i>Draw</li><li class="${stepCls(2)}"><i>2</i>Arrange</li><li class="${stepCls(3)}"><i>3</i>Discard</li>
            </ol>
            <div class="rr-hand-meta">
              <span class="${cx('rr-count-chip', hand.length >= 14 ? 'rr-c14' : 'rr-c13')}">${hand.length === 14 ? '14 cards · discard 1' : `${hand.length} cards`}</span>
              <span class="rr-hand-hint">${hint}</span>
            </div>
          </div>
          <div class="rr-pz-top">
          <div class="rr-status-pill rr-${status.kind}" role="status" aria-live="polite">
            <span class="rr-sp-dot"></span><span class="rr-status-text" title="${status.text}">${status.text}</span>
            ${left !== null ? html`<span class="${cx('rr-turn-timer', left <= 10 && 'rr-urgent')}"> · ${Math.ceil(left)}s</span>` : ''}
          </div>
          <div class="rr-check-strip" aria-label="Hand validation summary">
            <span class="${cx('rr-chk rr-pure', pure > 0 && 'rr-on')}"><i></i>Pure seq <b>${pure}</b></span>
            <span class="${cx('rr-chk rr-seq', seqs >= 2 && 'rr-on')}"><i></i>Sequences <b>${seqs}</b></span>
            <span class="${cx('rr-chk rr-set', sets > 0 && 'rr-on')}"><i></i>Sets <b>${sets}</b></span>
            <span class="${cx('rr-chk rr-bad', bad > 0 && 'rr-on rr-alert')}"><i></i>Invalid <b>${bad}</b></span>
            <span class="rr-chk-sep"></span>
            <span class="rr-chk rr-pts" title="Points you would lose if the round ended now"><small>Points</small><b>${y.currentPoints ?? 0}</b></span>
            <span class="rr-rule-status rr-${ruleCls}">${ruleText}</span>
          </div>
          </div>
          <div class="${cx('rr-hand-container rr-rack', st.drag && 'rr-is-dragging', fit.lines.length > 1 && 'rr-two-lines')}" aria-label="Your hand" style="--cw:${fit.w}px;--ov:${fit.ov};touch-action:${st.drag ? 'none' : 'pan-x'}">
            ${fit.lines.map((line, li) => html`<div class="rr-line" data-key="line-${li}">${line.map((blk) => {
              if (blk.loose) {
                const [from, to] = blk.loose
                const ids = loose.slice(from, to)
                const first = from === 0
                return html`<div class="${cx('rr-loose', !loose.length && 'rr-empty')}" data-key="g-loose-${from}">
                  <div class="rr-group-body rr-dz rr-loose-body" data-zone="-1">${ids.map(cardEl)}</div>
                  <div class="${cx('rr-group-head', !first && 'rr-head-ghost')}"><span class="rr-badge rr-ungrouped">${short ? 'Loose' : 'Ungrouped'}<b>${loose.length}</b></span></div>
                </div>`
              }
              const gi = blk.gi
              const g = groups[gi]
              const k = kinds[gi]
              const canAdd = sel.length > 0 && sel.some((id) => !g.includes(id))
              const narrow = g.length * fit.w * (1 - fit.ov) + fit.w * fit.ov < 112
              return html`<div class="${cx('rr-group', GROUP_OK(k) ? 'rr-kind-ok' : k === 'pending' ? 'rr-kind-pending' : 'rr-kind-bad', canAdd && arrange && 'rr-can-add')}" data-key="g-${g[0]}">
                <div class="rr-group-body rr-dz" data-zone="${gi}">${g.map(cardEl)}</div>
                <div class="rr-group-head"><span class="rr-badge rr-${k}" title="${GROUP_LABEL[k]}"><i>${GROUP_ICON(k)}</i>${narrow || short ? GROUP_SHORT[k] : GROUP_LABEL[k]}</span></div>
                ${arrange ? html`<button class="rr-g-add" type="button" title="Move selected cards into this group" data-click="rm.addTo" data-v="${gi}">+ Add</button>
                <button class="rr-g-x" type="button" title="Ungroup this group" aria-label="Ungroup this group" data-click="rm.dissolve" data-v="${gi}">×</button>` : ''}
              </div>`
            })}${li === fit.lines.length - 1 && st.drag && !loose.length ? html`<div class="rr-loose rr-empty" data-key="g-loose-drop"><div class="rr-group-body rr-dz rr-loose-body" data-zone="-1"></div><div class="rr-group-head"><span class="rr-badge rr-ungrouped">Ungroup</span></div></div>` : ''}${li === fit.lines.length - 1 && st.drag ? html`<div class="rr-loose rr-empty rr-new-zone" data-key="g-new"><div class="rr-group-body rr-dz" data-zone="new"></div><div class="rr-group-head"><span class="rr-badge rr-pending">New group</span></div></div>` : ''}</div>`)}
          </div>
          <div class="rr-action-bar">
            <div class="rr-ab-group" aria-label="Arrange">
              <button class="rr-act" data-click="rm.group" ${!arrange || sel.length < 2 ? raw('disabled') : ''} title="${sel.length >= 2 ? 'Group the selected cards' : 'Select two or more cards to group them'}"><span class="rr-ico">▣</span><span>Group</span></button>
              <button class="rr-act" data-click="rm.ungroup" ${!arrange || !sel.some((id) => groupedIds.has(id)) ? raw('disabled') : ''} title="Remove the selected cards from their groups"><span class="rr-ico">⇲</span><span>Ungroup</span></button>
              <button class="rr-act" data-click="rm.sort" ${!arrange ? raw('disabled') : ''} title="Sort by suit and rank"><span class="rr-ico">⇅</span><span>Sort</span></button>
              ${v.phase === 'arranging' && v.arrangeNeeded ? html`<button class="rr-act rr-success" data-click="rm.doneArranging"><span class="rr-ico">✓</span><span>Done arranging</span></button>` : ''}
            </div>
            ${v.phase === 'playing' ? html`<div class="rr-ab-group rr-end" aria-label="Finish">
              ${closedHidden ? html`<button class="rr-act rr-joker" data-click="rm.reveal" ${!y.canReveal || st.busy ? raw('disabled') : ''} title="${y.canReveal ? 'Show the joker to everyone' : 'Group a pure sequence on your turn to show the joker'}"><span class="rr-ico">★</span><span>Show Joker</span></button>` : ''}
              <button class="rr-act" data-click="rm.discard" ${!turn || !hasDrawn || sel.length !== 1 || st.busy ? raw('disabled') : ''} title="${!turn ? "It's not your turn." : !hasDrawn ? 'Draw a card first.' : sel.length === 1 ? 'Discard the selected card' : 'Select exactly one card to discard'}"><span class="rr-ico">⤒</span><span>Discard</span></button>
              <button class="rr-act rr-danger" data-click="rm.drop" ${!turn || hasDrawn || st.busy ? raw('disabled') : ''} title="${hasDrawn ? 'You can only drop before drawing.' : 'Drop out of this round'}"><span class="rr-ico">⏏</span><span>Drop</span></button>
              <button class="${cx('rr-act rr-declare', turn && y.declare.ready && 'rr-ready')}" data-click="rm.declare" ${!turn || !y.declare.ready || st.busy ? raw('disabled') : ''} title="${y.declare.ready ? 'Declare your hand' : y.declare.reason ?? ''}"><span class="rr-ico">♛</span><span>Declare</span></button>
            </div>` : ''}
          </div>` : ''}
        </section>
      </main>
      ${st.banner && Date.now() - st.banner.at < 1900 ? html`<div class="rr-banner-layer" aria-hidden="true"><div class="${cx('rr-banner', st.banner.cls)}" data-key="bn-${st.banner.at}"><div class="rr-banner-title">${st.banner.title}</div><div class="rr-banner-sub">${st.banner.sub}</div></div></div>` : ''}
      ${y && st.modal === 'declare' && turn && y.declare.ready ? declareModal(v, y) : ''}
      ${y && st.modal === 'drop' && turn ? dropModal(v, y) : ''}
      ${showResult ? resultModal(v, y, room) : ''}
      <span class="sr-only">${room.code}</span>
    </div>`
  },
}

on({
  'rm.down': (el, e) => startDrag(el, e),
  'rm.toggle': (el) => {
    if (Date.now() - st.justDragged < 120 || !canArrange()) return
    const id = el.getAttribute('data-card')
    feedback('card_flip', 'select')
    st.selected = st.selected.includes(id) ? st.selected.filter((x) => x !== id) : [...st.selected, id]
    invalidate()
  },
  'rm.drawClosed': () => draw('closed'),
  'rm.open': () => {
    const y = you()
    if (myTurn() && !y?.hasDrawn) draw('open')
    else if (st.selected.length === 1 && myTurn() && y?.hasDrawn) discard(st.selected[0])
  },
  'rm.sort': () => { commit(sortBySuit(you().hand, st.layout)); st.selected = []; feedback('shuffle') },
  'rm.group': () => { commit(move(st.layout, st.selected, 'new')); st.selected = [] },
  'rm.ungroup': () => { commit(ungroup(st.layout, st.selected)); st.selected = [] },
  'rm.addTo': (el) => { commit(move(st.layout, st.selected, Number(el.dataset.v))); st.selected = [] },
  'rm.dissolve': (el) => commit(dissolve(st.layout, Number(el.dataset.v))),
  'rm.discard': () => discard(st.selected[0]),
  'rm.declare': () => { st.modal = 'declare'; invalidate() },
  'rm.confirmDeclare': declare,
  'rm.drop': () => { st.modal = 'drop'; invalidate() },
  'rm.confirmDrop': () => { st.modal = null; act({ type: 'drop' }) },
  'rm.closeModal': () => { st.modal = null; invalidate() },
  'rm.modalBg': (el, e) => { if (e.target === el) { st.modal = null; invalidate() } },
  'rm.reveal': () => act({ type: 'reveal_joker' }),
  'rm.doneArranging': () => act({ type: 'finish_arranging' }),
  'rm.nextRound': () => act({ type: 'next_round' }),
  'rm.hideResult': () => { st.resultClosed = `${view()?.roundNumber}`; invalidate() },
  'rm.leaveTable': () => { const leave = ui.get().nav?.leave; if (leave) leave(); else navigate('/play/rummy') },
})
