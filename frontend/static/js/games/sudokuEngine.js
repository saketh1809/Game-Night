/** Client-side Sudoku logic for solo play (works offline). */
export const DIFFICULTIES = ['easy', 'medium', 'hard', 'expert', 'master', 'grandmaster']

export const ROW = (i) => Math.floor(i / 9)
export const COL = (i) => i % 9
export const BOX = (i) => Math.floor(ROW(i) / 3) * 3 + Math.floor(COL(i) / 3)

export const PEERS = Array.from({ length: 81 }, (_, i) =>
  Array.from({ length: 81 }, (_, j) => j).filter((j) => j !== i && (ROW(j) === ROW(i) || COL(j) === COL(i) || BOX(j) === BOX(i))))
export const UNITS = [
  ...Array.from({ length: 9 }, (_, b) => Array.from({ length: 81 }, (_, i) => i).filter((i) => BOX(i) === b)),
  ...Array.from({ length: 9 }, (_, r) => Array.from({ length: 9 }, (_, c) => r * 9 + c)),
  ...Array.from({ length: 9 }, (_, c) => Array.from({ length: 9 }, (_, r) => r * 9 + c)),
]

export const parse = (s) => Array.from(s, (ch) => Number(ch) || 0)

export function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function shuffled(a, rand) {
  const x = [...a]
  for (let i = x.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[x[i], x[j]] = [x[j], x[i]]
  }
  return x
}

/** Validity- and difficulty-preserving random symmetry (same as the server's). */
export function transform(puzzle, solution, rand) {
  const digits = shuffled([1, 2, 3, 4, 5, 6, 7, 8, 9], rand)
  const relabel = (v) => (v ? digits[v - 1] : 0)
  const perm3 = () => shuffled([0, 1, 2], rand).flatMap((b) => shuffled([0, 1, 2], rand).map((k) => b * 3 + k))
  const rows = perm3()
  const cols = perm3()
  const transpose = rand() < 0.5
  const apply = (g) => {
    const out = new Array(81).fill(0)
    for (let r = 0; r < 9; r++)
      for (let c = 0; c < 9; c++) out[transpose ? c * 9 + r : r * 9 + c] = relabel(g[rows[r] * 9 + cols[c]])
    return out
  }
  return { puzzle: apply(puzzle), solution: apply(solution) }
}

let bankPromise = null
export function loadBank() {
  bankPromise ??= fetch('/data/sudoku_bank.json').then((r) => {
    if (!r.ok) throw new Error('Puzzle bank unavailable')
    return r.json()
  }).catch((e) => { bankPromise = null; throw e })
  return bankPromise
}

export async function newPuzzle(difficulty, seed = Date.now()) {
  const bank = await loadBank()
  const rand = mulberry32(seed)
  const list = bank[difficulty]
  const entry = list[Math.floor(rand() * list.length)]
  return transform(parse(entry.p), parse(entry.s), rand)
}

export function candidates(values, i) {
  if (values[i]) return []
  const used = new Set(PEERS[i].map((p) => values[p]))
  return [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) => !used.has(d))
}

/** Cells whose value clashes with a peer. */
export function conflicts(values) {
  const out = new Set()
  for (let i = 0; i < 81; i++) {
    const v = values[i]
    if (!v) continue
    for (const p of PEERS[i]) if (values[p] === v) out.add(i)
  }
  return out
}

/** How many correct placements of each digit are still missing. */
export function remainingCounts(values, isCorrect) {
  const rem = new Array(10).fill(9)
  rem[0] = 0
  for (let i = 0; i < 81; i++) {
    const v = values[i]
    if (v && isCorrect(i)) rem[v]--
  }
  return rem
}

export function findHint(values, solution, preferCell) {
  for (const [ui, unit] of UNITS.entries()) {
    for (let d = 1; d <= 9; d++) {
      if (unit.some((i) => values[i] === d)) continue
      const spots = unit.filter((i) => !values[i] && candidates(values, i).includes(d))
      if (spots.length === 1) {
        const kind = ui < 9 ? 'box' : ui < 18 ? 'row' : 'column'
        return { cell: spots[0], value: d, technique: 'Hidden single', explanation: `${d} has only one possible place in this ${kind}.` }
      }
    }
  }
  for (let i = 0; i < 81; i++) {
    const c = candidates(values, i)
    if (c.length === 1) return { cell: i, value: c[0], technique: 'Naked single', explanation: `Every other number already appears in this cell's row, column or box, so it must be ${c[0]}.` }
  }
  if (solution) {
    const cell = preferCell != null && !values[preferCell] ? preferCell : values.findIndex((v) => !v)
    if (cell >= 0) return { cell, value: solution[cell], technique: 'Reveal', explanation: 'No simple single is available, so this cell is revealed.' }
  }
  return null
}

export const noteToggle = (mask, d) => mask ^ (1 << d)
export const noteHas = (mask, d) => ((mask >> d) & 1) === 1
export function clearPeerNotes(notes, cell, d) {
  const out = [...notes]
  for (const p of PEERS[cell]) out[p] &= ~(1 << d)
  out[cell] = 0
  return out
}

/** Units (row/col/box) that `cell` completes correctly — used for the completion wave. */
export function completedUnits(values, isCorrect, cell) {
  return UNITS.filter((u) => u.includes(cell) && u.every((i) => values[i] && isCorrect(i)))
}

// ---- local storage --------------------------------------------------------------------
const KEY = 'gn-sudoku-save'
const PB = 'gn-sudoku-pb'

export function loadSudokuSave() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    return s && Array.isArray(s.values) && s.values.length === 81 ? s : null
  } catch { return null }
}
export function saveSudoku(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* storage full */ }
}
export const clearSudokuSave = () => localStorage.removeItem(KEY)
export function personalBests() {
  try { return JSON.parse(localStorage.getItem(PB) ?? '{}') } catch { return {} }
}
export function recordBest(d, seconds) {
  const pb = personalBests()
  if (pb[d] !== undefined && pb[d] <= seconds) return false
  pb[d] = seconds
  localStorage.setItem(PB, JSON.stringify(pb))
  return true
}

/** True once the player has done anything in a saved puzzle (an entry, a note, a mistake or a hint). */
export function saveStarted(s) {
  if (!s) return false
  return s.progress > 0 || s.mistakes > 0 || s.hintsUsed > 0
    || s.values.some((x, i) => x && !s.puzzle[i]) || (s.notes ?? []).some((n) => n)
}
