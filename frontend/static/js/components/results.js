/** End-of-game results dialog (all room games). */
import { html, raw, on } from '../core/dom.js'
import { icon } from '../icons.js'
import { btn, avatar } from './ui.js'
import { dialogFrame } from './overlays.js'
import { roomStore, roomEmit, sendAction, seatList } from '../state/room.js'
import { addRecent } from '../state/recent.js'
import { celebrate } from '../lib/confetti.js'
import { feedback } from '../lib/feedback.js'
import { navigate } from '../core/router.js'
import { invalidate } from '../core/store.js'

const st = { open: false, closing: false, shownFor: null, timer: null }

/** Called on every room store change. */
export function watchResults() {
  const { results, state, room } = roomStore.get()
  if (room?.status === 'playing' && st.open) { st.open = false }
  if (!results || !state || !room || room.status !== 'finished') return
  const key = `${room.code}:${state.version}:${results.rankings.join(',')}`
  if (st.shownFor === key) return
  st.shownFor = key
  const won = results.winners.some((w) => state.controlledSeats.includes(w))
  clearTimeout(st.timer)
  st.timer = setTimeout(() => {
    st.open = true
    if (won) { feedback('victory', 'complete'); celebrate('big') } else feedback(results.winners.length ? 'defeat' : 'round_end')
    addRecent({ game: room.gameType, mode: room.mode, result: won ? 'won' : 'played' })
    invalidate()
  }, room.gameType === 'rummy' ? 300 : 1300)
}

export function resetResults() { st.open = false; st.shownFor = null; clearTimeout(st.timer) }

function close() {
  st.closing = true
  invalidate()
  setTimeout(() => { st.open = false; st.closing = false; invalidate() }, 170)
}

export function resultsDialog() {
  const { results, state, room } = roomStore.get()
  if (!st.open || !results || !room || !state || room.gameType === 'rummy') return ''  // rummy shows its own round summary on the table
  const seats = seatList(state)
  const byId = Object.fromEntries(seats.map((s) => [s.id, s]))
  const isHost = room.hostId === room.you
  const me = room.members.find((m) => m.id === room.you)
  const humans = room.members.filter((m) => m.connected)
  const agreed = humans.filter((m) => m.rematch).length
  const summary = results.summary || {}
  const won = results.winners.some((w) => state.controlledSeats.includes(w))
  const title = results.winners.length === 0 ? (summary.tie ? "It's a tie!" : summary.draw ? 'Draw' : 'Game over') : won ? 'You won! 🎉' : `${byId[results.winners[0]]?.name ?? 'Someone'} wins`
  const fmtScore = (score) => (room.gameType === 'sudoku' ? `${score}%` : room.gameType === 'snakes' ? `sq ${score}` : room.gameType === 'ludo' ? `${score}/4 home` : room.gameType === 'chess' ? (score === 0.5 ? '½' : score) : score)
  const footer = room.spectating ? html`${btn({ variant: 'ghost', icon: 'house', label: 'Home', click: 'res.home' })}${btn({ label: 'Keep watching', icon: 'eye', click: 'res.close' })}` : html`
    ${btn({ variant: 'ghost', icon: 'house', label: 'Home', click: 'res.home' })}
    ${room.gameType === 'rummy'
      ? (isHost ? btn({ icon: 'rotate-ccw', label: 'Next deal', click: 'res.next' }) : btn({ variant: 'secondary', label: 'Waiting for host…', click: 'res.close' }))
      : btn({ icon: 'rotate-ccw', click: 'res.rematch', disabled: !!me?.rematch && room.mode === 'online', label: room.mode === 'online' ? (me?.rematch ? `Waiting (${agreed}/${humans.length})` : 'Rematch') : 'Play again' })}
    ${isHost && room.mode === 'online' && room.gameType !== 'rummy' ? btn({ variant: 'secondary', label: 'Lobby', click: 'res.lobby' }) : ''}`
  const body = html`<ol class="results-list">${results.rankings.map((sid, i) => {
    const s = byId[sid]
    const score = results.scores[sid]
    const crown = i === 0 && results.winners.includes(sid)
    return html`<li class="result-row ${crown ? 'is-winner' : ''}" style="--i:${i}">
      <span class="rank">${crown ? raw(icon('crown', 20, 'text-warn')) : i < 3 ? raw(icon('medal', 18, 'muted')) : i + 1}</span>
      ${avatar(s?.avatar ?? 0, 34)}
      <span class="flex-1 bold">${s?.name ?? 'Player'}${state.controlledSeats.includes(sid) ? html`<span class="muted"> (you)</span>` : ''}</span>
      ${score !== undefined ? html`<span class="mono bold">${fmtScore(score)}</span>` : ''}
    </li>`
  })}</ol>
  ${typeof summary.seconds === 'number' && summary.seconds > 0 ? html`<p class="mt-3 small muted">Time: ${Math.floor(summary.seconds / 60)}m ${summary.seconds % 60}s · ${summary.difficulty ?? ''}</p>` : ''}`
  return raw(dialogFrame({ key: 'results', title, description: room.gameType === 'rummy' ? `Deal ${summary.round ?? ''} finished · lower score is better` : room.gameType === 'chess' && summary.reason ? `${summary.reason[0].toUpperCase()}${summary.reason.slice(1)} · ${Math.ceil((summary.moves ?? 0) / 2)} moves` : undefined, body, footer, close: 'res.close', cls: st.closing ? '' : 'dialog-celebrate' })
    .s.replace('class="dialog-root', `class="dialog-root${st.closing ? ' is-closing' : ''}`))
}

on({
  'res.close': close,
  'res.home': () => { st.open = false; navigate('/') },
  'res.next': () => sendAction({ type: 'next_round' }).then(close),
  'res.rematch': () => roomEmit('rematch_requested'),
  'res.lobby': () => roomEmit('return_to_lobby'),
})
