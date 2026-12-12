/** Online Sudoku (race or co-op); the server checks every entry. */
import { html, raw, on, cx } from '../core/dom.js'
import { avatar } from '../components/ui.js'
import { reactionBubble } from '../components/gameParts.js'
import { sudokuBoard, numberPad, tool } from './sudokuBoard.js'
import { noteToggle, parse, remainingCounts } from './sudokuEngine.js'
import { R, sendAction } from '../state/room.js'
import { S } from '../state/settings.js'
import { feedback } from '../lib/feedback.js'
import { formatTime } from '../lib/utils.js'
import { invalidate } from '../core/store.js'

const st = { selected: null, notesMode: false, localNotes: new Array(81).fill(0), tick: null, shake: 0, puzzle: null }

function derive() {
  const env = R().state
  const v = env?.game
  if (!v) return null
  if (st.puzzle !== v.puzzle) { st.puzzle = v.puzzle; st.localNotes = new Array(81).fill(0); st.selected = null }
  const givens = parse(v.puzzle)
  const coop = v.mode === 'coop'
  const values = [...givens]
  if (v.board) for (const [k, e] of Object.entries(v.board.entries)) values[Number(k)] = e.v
  const okCell = (i) => !!givens[i] || !!v.board?.entries[String(i)]?.ok
  let notes
  if (!coop) notes = st.localNotes.map((n, i) => (values[i] ? 0 : n))
  else {
    notes = new Array(81).fill(0)
    for (const [k, ds] of Object.entries(v.board?.notes ?? {})) notes[Number(k)] = ds.reduce((m, d) => m | (1 << d), 0)
  }
  return { env, v, givens, coop, values, okCell, notes, me: env.seatId }
}

function select(i) {
  const d = derive()
  if (!d) return
  st.selected = i
  feedback(null, 'select')
  invalidate()
  if (d.coop) sendAction({ type: 'select', cell: i })
}
function input(n) {
  const d = derive()
  if (!d) return
  const sel = st.selected
  if (sel === null || d.givens[sel] || d.okCell(sel)) { feedback('invalid'); return }
  if (st.notesMode) {
    if (d.coop) sendAction({ type: 'note', cell: sel, value: n })
    else { st.localNotes = st.localNotes.map((m, i) => (i === sel ? noteToggle(m, n) : m)); invalidate() }
    feedback('click', 'select')
    return
  }
  sendAction({ type: 'place', cell: sel, value: n })
}
function erase() {
  const d = derive()
  if (!d || st.selected === null) return
  if (!d.coop) { st.localNotes = st.localNotes.map((m, i) => (i === st.selected ? 0 : m)); invalidate() }
  if (d.v.board?.entries[String(st.selected)]) sendAction({ type: 'erase', cell: st.selected })
}

export const SudokuOnlineBoard = {
  reset() { st.selected = null; st.puzzle = null; clearInterval(st.tick); st.tick = null },
  onEvent(e) {
    if (e.name === 'cell_result') {
      feedback(e.payload.ok ? 'place' : 'mistake', e.payload.ok ? 'select' : 'invalid')
      if (!e.payload.ok) { st.shake = Date.now(); setTimeout(invalidate, 520) }
    }
    if (e.name === 'hint') feedback('hint')
    if (e.name === 'player_finished') feedback('complete')
  },
  keydown(e) {
    if (/^[1-9]$/.test(e.key)) { input(Number(e.key)); return true }
    const moves = { ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1 }
    if (e.key in moves) { e.preventDefault(); select(Math.min(80, Math.max(0, (st.selected ?? 40) + moves[e.key]))); return true }
    if (e.key === 'Backspace' || e.key === 'Delete') { erase(); return true }
    if (e.key.toLowerCase() === 'n') { st.notesMode = !st.notesMode; invalidate(); return true }
  },
  render() {
    st.tick ??= setInterval(() => { if (R().state?.gameType === 'sudoku') invalidate() }, 1000)
    const d = derive()
    if (!d) return ''
    const { v, givens, coop, values, okCell, notes, me } = d
    const seatName = Object.fromEntries(v.players.map((p) => [p.id, p.name]))
    const editors = Object.fromEntries(Object.entries(v.locks ?? {}).filter(([, sid]) => sid !== me).map(([c, sid]) => [Number(c), seatName[sid] ?? '']))
    const mine = v.players.find((p) => p.id === me)
    const elapsed = v.startedAt ? Math.floor(((v.finished && mine?.seconds) ? mine.seconds * 1000 : Date.now() - v.startedAt) / 1000) : 0
    const hintsLeft = Math.max(0, v.settings.hints - (v.board?.hintsUsed ?? 0))
    const hintWait = v.board?.hintReadyAt ? Math.max(0, Math.ceil((v.board.hintReadyAt - Date.now()) / 1000)) : 0
    const done = !!v.board?.finishedAt || mine?.out
    const remaining = remainingCounts(values, okCell)
    return html`<div class="safe-pad sdk-online">
      <aside class="sdk-players">
        <div class="sdk-plist no-scrollbar">${v.players.map((p) => html`<div class="${cx('sdk-pcard', p.id === me && 'is-me', p.finished && 'is-done')}" data-key="sp-${p.id}">
          <span class="rel">${avatar(p.avatar, 32, { dim: p.out })}${reactionBubble({ seatIds: [p.id] })}</span>
          <div class="min-w-0 flex-1"><div class="truncate small bold">${p.name}${p.id === me ? ' (you)' : ''}</div>
          <div class="mini-bar mt-1"><span style="width:${p.progress}%"></span></div>
          <div class="tiny muted mt-05">${p.finished ? `Finished · ${formatTime(p.seconds ?? 0)}` : p.out ? 'Out' : `${p.progress}% · ${p.mistakes} mistakes`}</div></div></div>`)}</div>
        ${coop ? html`<p class="tiny muted mt-2 hide-mobile">Co-op: one shared board. A yellow outline shows a cell someone else is editing.</p>` : ''}
      </aside>
      <section class="sdk-main-online">
        <div class="sdk-stats">
          <span class="bold cap">${v.difficulty} · ${coop ? 'Co-op' : 'Race'}</span>
          <span>Mistakes <b class="${v.board?.mistakes ? 'text-bad' : ''}">${v.board?.mistakes ?? 0}${v.settings.maxMistakes ? `/${v.settings.maxMistakes}` : ''}</b></span>
          <span class="mono bold">${formatTime(elapsed)}</span>
        </div>
        ${sudokuBoard({ givens, values: v.solution && done ? parse(v.solution) : values, notes, selected: st.selected, isWrong: (i) => !!values[i] && !okCell(i), click: 'sdko.cell', editors: coop ? editors : undefined, shake: st.shake && Date.now() - st.shake < 500 ? st.shake : 0 })}
        <div class="tools-4 mt-3">
          ${tool({ label: 'Erase', ic: 'eraser', click: 'sdko.erase' })}
          ${tool({ label: st.notesMode ? 'Notes on' : 'Notes', ic: 'pencil-line', click: 'sdko.notes', active: st.notesMode })}
          ${tool({ label: hintWait && hintsLeft ? `Hint ${hintWait}s` : 'Hint', ic: hintWait && hintsLeft ? 'hourglass' : 'lightbulb', click: 'sdko.hint', disabled: !hintsLeft || !S().showHints || done || hintWait > 0, badge: hintsLeft })}
          ${!coop ? tool({ label: 'Give up', ic: 'flag', click: 'sdko.giveup', disabled: done }) : raw('<span></span>')}
        </div>
        <div class="mt-2">${numberPad({ remaining, click: 'sdko.num', dimCompleted: S().sudokuDimCompleted, notesMode: st.notesMode })}</div>
        ${mine?.finished && !v.finished ? html`<p class="mt-3 center bold text-good pop-in">You finished! Waiting for the others…</p>` : ''}
      </section>
    </div>`
  },
}

on({
  'sdko.cell': (el) => select(Number(el.dataset.v)),
  'sdko.num': (el) => input(Number(el.dataset.v)),
  'sdko.erase': erase,
  'sdko.notes': () => { st.notesMode = !st.notesMode; invalidate() },
  'sdko.hint': () => sendAction({ type: 'hint' }),
  'sdko.giveup': () => sendAction({ type: 'give_up' }),
})
