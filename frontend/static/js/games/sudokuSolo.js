/** Solo Sudoku page (fully offline: puzzles come from the cached bank). */
import { html, raw, on, cx } from '../core/dom.js'
import { icon } from '../icons.js'
import { topBar, rulesButton } from '../components/topbar.js'
import { btn, skeleton } from '../components/ui.js'
import { dialogFrame } from '../components/overlays.js'
import { sudokuBoard, numberPad, tool } from './sudokuBoard.js'
import { DIFFICULTIES, clearPeerNotes, conflicts as findConflicts, findHint, newPuzzle, noteToggle, remainingCounts, completedUnits,
  loadSudokuSave, saveSudoku, clearSudokuSave, personalBests, recordBest } from './sudokuEngine.js'
import { S } from '../state/settings.js'
import { ui, confirmDialog } from '../state/ui.js'
import { session } from '../state/session.js'
import { feedback } from '../lib/feedback.js'
import { celebrate } from '../lib/confetti.js'
import { Api } from '../lib/api.js'
import { formatTime } from '../lib/utils.js'
import { navigate } from '../core/router.js'
import { invalidate } from '../core/store.js'

let s = null                // game state
const HINT_COOLDOWN = 20
const v = { hintAt: null, selected: null, notesMode: false, paused: false, hint: null, newPb: false, timer: null, wave: null, shake: 0, error: null }

const snap = () => ({ values: s.values, notes: s.notes })
const pushHist = () => { s.past = [...s.past.slice(-199), snap()]; s.future = [] }
const fresh = (difficulty, puzzle, solution) => ({ difficulty, puzzle, solution, values: [...puzzle], notes: new Array(81).fill(0), mistakes: 0, hintsUsed: 0, elapsed: 0, past: [], future: [], done: false })
const progress = () => {
  if (!s) return 0
  const empties = s.puzzle.filter((x) => !x).length
  const correct = s.values.filter((x, i) => !s.puzzle[i] && x === s.solution[i]).length
  return Math.round((100 * correct) / Math.max(1, empties))
}
const isCorrect = (i) => s.values[i] === s.solution[i]

function persist() {
  if (!s) return
  if (s.done) clearSudokuSave()
  else saveSudoku({ difficulty: s.difficulty, puzzle: s.puzzle, solution: s.solution, values: s.values, notes: s.notes, mistakes: s.mistakes, hintsUsed: s.hintsUsed, elapsed: s.elapsed, progress: progress(), savedAt: Date.now() })
}

function changed() { persist(); invalidate() }

async function start(d) {
  s = null
  v.error = null
  invalidate()
  try {
    const { puzzle, solution } = await newPuzzle(d, Date.now() ^ Math.floor(Math.random() * 1e9))
    s = fresh(d, puzzle, solution)
    Object.assign(v, { selected: null, paused: false, newPb: false, hint: null, wave: null, hintAt: null })
    feedback('start')
    changed()
  } catch {
    v.error = 'Could not load the puzzle bank. Connect once so it can be cached for offline play.'
    invalidate()
  }
}

function wave(cell) {
  const units = completedUnits(s.values, isCorrect, cell)
  if (!units.length) return
  const cells = new Map()
  for (const u of units) u.forEach((i, k) => { if (!cells.has(i)) cells.set(i, k) })
  v.wave = { cells, at: Date.now() }
  feedback('valid')
  setTimeout(() => { if (v.wave && Date.now() - v.wave.at >= 900) { v.wave = null; invalidate() } }, 950)
}

function finish() {
  s.done = true
  feedback('complete', 'complete')
  celebrate('big')
  v.newPb = recordBest(s.difficulty, s.elapsed)
  if (session.get().user) Api.soloResult({ gameType: 'sudoku', difficulty: s.difficulty, seconds: s.elapsed }).catch(() => undefined)
}

function place(cell, d) {
  if (s.puzzle[cell] || s.values[cell] === s.solution[cell]) return
  pushHist()
  const values = [...s.values]
  values[cell] = values[cell] === d ? 0 : d
  const correct = values[cell] === s.solution[cell]
  let notes = [...s.notes]
  notes[cell] = 0
  if (correct && S().sudokuAutoNotes) notes = clearPeerNotes(notes, cell, d)
  if (values[cell] && !correct) { s.mistakes++; v.shake = Date.now() }
  s.values = values
  s.notes = notes
  if (correct) wave(cell)
  if (values.every((x, i) => x === s.solution[i])) finish()
}

function input(d) {
  if (!s || v.selected === null || v.paused || s.done) return
  const cell = v.selected
  if (s.puzzle[cell]) { feedback('invalid', 'invalid'); return }
  if (v.notesMode) {
    if (s.values[cell]) return
    pushHist()
    s.notes = s.notes.map((m, i) => (i === cell ? noteToggle(m, d) : m))
    feedback('click', 'select')
    return changed()
  }
  const was = s.values[cell]
  place(cell, d)
  if (was !== d) feedback(s.solution[cell] !== d ? 'mistake' : 'place', s.solution[cell] !== d ? 'invalid' : 'select')
  changed()
}

function erase() {
  if (!s || v.selected === null || s.done) return
  const c = v.selected
  if (s.puzzle[c] || (!s.values[c] && !s.notes[c]) || s.values[c] === s.solution[c]) return
  pushHist()
  s.values = s.values.map((x, i) => (i === c ? 0 : x))
  s.notes = s.notes.map((x, i) => (i === c ? 0 : x))
  feedback('click')
  changed()
}

function undo() {
  const prev = s?.past.at(-1)
  if (!prev || s.done) return
  s.future = [snap(), ...s.future]
  s.past = s.past.slice(0, -1)
  Object.assign(s, prev)
  changed()
}
function redo() {
  const next = s?.future[0]
  if (!next || s.done) return
  s.past = [...s.past, snap()]
  s.future = s.future.slice(1)
  Object.assign(s, next)
  changed()
}

/** Seconds until the next hint is allowed (counts game time, so it pauses with the game). */
function hintWait() {
  if (!s || v.hintAt === null) return 0
  return Math.max(0, HINT_COOLDOWN - (s.elapsed - v.hintAt))
}

function hint() {
  if (!s || v.paused || s.done) return
  const limit = S().sudokuHintLimit
  if (s.hintsUsed >= limit) { feedback('invalid'); v.hint = 'No hints left for this puzzle (change the limit in Settings).'; return invalidate() }
  const wait = hintWait()
  if (wait > 0) { feedback('invalid'); v.hint = `Next hint in ${wait} s. Try a few cells yourself first.`; return invalidate() }
  const clean = s.values.map((x, i) => (x === s.solution[i] ? x : 0))
  const h = findHint(clean, s.solution, v.selected)
  if (!h) return
  v.hintAt = s.elapsed
  pushHist()
  s.values = s.values.map((x, i) => (i === h.cell ? h.value : x))
  s.notes = clearPeerNotes(s.notes, h.cell, h.value)
  s.hintsUsed++
  v.selected = h.cell
  v.hint = `${h.technique}: ${h.explanation}`
  feedback('hint')
  wave(h.cell)
  if (s.values.every((x, i) => x === s.solution[i])) finish()
  changed()
}

function restart() {
  if (!s) return
  Object.assign(s, { values: [...s.puzzle], notes: new Array(81).fill(0), mistakes: 0, hintsUsed: 0, elapsed: 0, past: [], future: [], done: false })
  v.hint = null
  v.hintAt = null
  changed()
}

export const SudokuSoloPage = {
  enter(_p, query) {
    const save = query.get('resume') ? loadSudokuSave() : null
    if (save) { s = { ...save, past: [], future: [], done: false }; v.selected = null; v.paused = false; invalidate() }
    else {
      const d = query.get('difficulty') || 'medium'
      start(DIFFICULTIES.includes(d) ? d : 'medium')
    }
    clearInterval(v.timer)
    v.timer = setInterval(() => {
      if (!s || s.done || v.paused || document.visibilityState !== 'visible') return
      s.elapsed++
      if (s.elapsed % 5 === 0) persist()
      const el = document.getElementById('sdk-clock')
      if (el && v.hintAt === null) el.firstChild.textContent = formatTime(s.elapsed)
      else { if (hintWait() === 0) v.hintAt = null; invalidate() }
    }, 1000)
    ui.set({ gameContext: 'sudoku-solo', nav: { rules: 'sudoku', restart } })
  },
  leave() {
    clearInterval(v.timer)
    persist()
    ui.set({ nav: null, gameContext: null })
  },
  guard() {
    if (!s || s.done || !s.elapsed) return null
    return (proceed) => confirmDialog({ title: 'Are you sure you want to exit?', confirm: 'Exit puzzle', cancel: 'Keep solving', onConfirm: proceed,
      body: 'Your progress is saved on this device, so you can resume this puzzle later from the home screen.' })
  },
  keydown(e) {
    if (!s || e.target.tagName === 'INPUT') return
    if (/^[1-9]$/.test(e.key)) { input(Number(e.key)); return true }
    const moves = { ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1 }
    if (e.key in moves) { e.preventDefault(); v.selected = Math.min(80, Math.max(0, (v.selected ?? 40) + moves[e.key])); invalidate(); return true }
    if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') { erase(); return true }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return true }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return true }
    if (e.key.toLowerCase() === 'n') { v.notesMode = !v.notesMode; invalidate(); return true }
    if (e.key.toLowerCase() === 'h') { hint(); return true }
    if (e.key.toLowerCase() === 'p' || e.key === 'Escape') { if (!s.done) { v.paused = !v.paused; invalidate() } }
  },
  overlays() {
    if (!s?.done) return ''
    const nextDiff = DIFFICULTIES[Math.min(DIFFICULTIES.length - 1, DIFFICULTIES.indexOf(s.difficulty) + 1)]
    const pb = personalBests()[s.difficulty]
    const stat = (label, value, hl) => html`<div class="${cx('stat-tile center', hl && 'is-ring-good')}"><dt class="tiny muted bold upper">${label}</dt><dd class="stat-num cap">${value}</dd></div>`
    return dialogFrame({ key: 'sdk-done', title: 'Puzzle solved! 🎉', dismissible: false, cls: 'dialog-celebrate',
      body: html`<dl class="grid-2 gap-3">${stat('Time', formatTime(s.elapsed))}${stat('Difficulty', s.difficulty)}${stat('Mistakes', String(s.mistakes))}${stat('Hints used', String(s.hintsUsed))}${stat('Personal best', pb !== undefined ? formatTime(pb) : '—', v.newPb)}</dl>
        ${v.newPb ? html`<p class="mt-3 center bold text-good">New personal best!</p>` : ''}`,
      footer: html`${btn({ variant: 'ghost', label: 'Home', click: 'sdks.home' })}${btn({ variant: 'secondary', label: 'Play again', click: 'sdks.again' })}${nextDiff !== s.difficulty ? btn({ label: html`Next: <span class="cap">${nextDiff}</span>`, click: 'sdks.next', v: nextDiff }) : ''}` })
  },
  render() {
    const bar = (title) => topBar({ back: () => navigate('/play/sudoku'), menu: true, needsServer: false, title, right: rulesButton('sudoku') })
    if (v.error) return html`${bar('Sudoku')}<main class="page empty-state"><p>${v.error}</p><div class="mt-4">${btn({ label: 'Try again', click: 'sdks.again' })}</div></main>`
    if (!s) return html`${bar('Sudoku')}<main class="page sdk-wrap stack-3">${skeleton('h-10')}${skeleton('aspect-square')}</main>`
    const limit = S().sudokuHintLimit
    const pr = progress()
    const conflictSet = findConflicts(s.values)
    const remaining = remainingCounts(s.values, isCorrect)
    return html`${bar(html`<span class="cap">${s.difficulty}</span>`)}
    <main class="page safe-pad sdk-wrap sdk-solo">
      <div class="sdk-main">
        <div class="sdk-stats">
          <span class="bold">Mistakes <span class="${s.mistakes ? 'text-bad' : 'muted'}" data-key="mk-${s.mistakes}">${s.mistakes}</span></span>
          <span class="row-2"><span class="mini-bar w-20"><span style="width:${pr}%"></span></span><span class="muted">${pr}%</span></span>
          <button class="clock-btn" id="sdk-clock" data-click="sdks.pause" aria-label="${v.paused ? 'Resume' : 'Pause'}">${formatTime(s.elapsed)}${raw(icon(v.paused ? 'play' : 'pause', 16))}</button>
        </div>
        <div class="rel">
          ${sudokuBoard({ givens: s.puzzle, values: s.values, notes: s.notes, selected: v.selected, isWrong: (i) => !!s.values[i] && s.values[i] !== s.solution[i], conflicts: conflictSet, click: 'sdks.cell', disabled: v.paused, wave: v.wave, shake: v.shake && Date.now() - v.shake < 500 ? v.shake : 0 })}
          ${v.paused ? html`<button class="pause-veil" data-click="sdks.pause"><span class="pause-card">${raw(icon('play', 20))}Paused — tap to resume</span></button>` : ''}
        </div>
      </div>
      <div class="sdk-side">
        ${v.hint ? html`<p class="hint-box" role="status" data-key="hint-${v.hint}">${raw(icon('lightbulb', 14, 'text-accent'))} ${v.hint}</p>` : ''}
        <div class="tools-5">
          ${tool({ label: 'Undo', ic: 'undo-2', click: 'sdks.undo', disabled: !s.past.length })}
          ${tool({ label: 'Redo', ic: 'redo-2', click: 'sdks.redo', disabled: !s.future.length })}
          ${tool({ label: 'Erase', ic: 'eraser', click: 'sdks.erase' })}
          ${tool({ label: v.notesMode ? 'Notes on' : 'Notes', ic: 'pencil-line', click: 'sdks.notes', active: v.notesMode })}
          ${tool({ label: hintWait() > 0 ? `Hint ${hintWait()}s` : 'Hint', ic: hintWait() > 0 ? 'hourglass' : 'lightbulb', click: 'sdks.hint', disabled: !S().showHints || hintWait() > 0, badge: limit >= 99 ? null : Math.max(0, limit - s.hintsUsed) })}
        </div>
        ${numberPad({ remaining, click: 'sdks.num', dimCompleted: S().sudokuDimCompleted, notesMode: v.notesMode })}
        <p class="tiny muted center hide-touch">Keys: 1–9 · arrows · N notes · H hint · Ctrl+Z undo · P pause</p>
      </div>
    </main>`
  },
}

on({
  'sdks.cell': (el) => { v.selected = Number(el.dataset.v); v.hint = null; feedback(null, 'select'); invalidate() },
  'sdks.num': (el) => input(Number(el.dataset.v)),
  'sdks.undo': undo, 'sdks.redo': redo, 'sdks.erase': erase, 'sdks.hint': hint,
  'sdks.notes': () => { v.notesMode = !v.notesMode; invalidate() },
  'sdks.pause': () => { if (s && !s.done) { v.paused = !v.paused; invalidate() } },
  'sdks.home': () => navigate('/'),
  'sdks.again': () => start(s?.difficulty ?? 'medium'),
  'sdks.next': (el) => start(JSON.parse(el.dataset.v)),
})
