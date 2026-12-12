/** Sudoku board + number pad views, shared by solo and online play. */
import { html, raw, cx } from '../core/dom.js'
import { icon } from '../icons.js'
import { ROW, COL, BOX, noteHas } from './sudokuEngine.js'
import { S } from '../state/settings.js'

export const SUDOKU_THEMES = {
  'Classic White': ['#ffffff', '#c7cbe0', '#30344f', '#1c1f33', '#4f46e5', '#dbe2ff', '#eef1ff', '#c7d2fe', '#dc2626', '#6b7280'],
  'Dark Minimal': ['#161a2b', '#2c3250', '#8a92b8', '#eceffd', '#8ea2ff', '#2f3866', '#1e2440', '#3a4680', '#ff7a7a', '#9aa3c7'],
  'Ocean Blue': ['#f0f9ff', '#bae6fd', '#0c4a6e', '#082f49', '#0284c7', '#bae6fd', '#e0f2fe', '#7dd3fc', '#e11d48', '#0369a1'],
  Pastel: ['#fffaf5', '#f3d9e5', '#a26a8a', '#4a2f40', '#c0507f', '#fde2ef', '#fdf0f6', '#f9c6dc', '#d6336c', '#8d6e7f'],
  Paper: ['#f7f1e3', '#d9ccab', '#5c4b2b', '#2e2615', '#2f5d9b', '#eadfbf', '#f0e7cf', '#dccb98', '#b42318', '#6f6145'],
  'High Contrast': ['#000000', '#5a5a5a', '#ffffff', '#ffffff', '#ffd400', '#1f4fff', '#1a1a1a', '#3d3d3d', '#ff4d4d', '#d0d0d0'],
}
const VARS = ['--sb', '--sl', '--sL', '--sg', '--su', '--ss', '--sr', '--sm', '--se', '--sn']
export const themeStyle = () => (SUDOKU_THEMES[S().gameThemes.sudoku] ?? SUDOKU_THEMES['Classic White']).map((c, i) => `${VARS[i]}:${c}`).join(';')

/**
 * o: { givens, values, notes, selected, isWrong(i), conflicts:Set, editors:{cell:name}, disabled, wave:{cells:Set, at}, click, lastPlaced }
 */
export function sudokuBoard(o) {
  const mistakes = S().mistakeHighlight
  const sel = o.selected
  const selVal = sel !== null && sel !== undefined ? o.values[sel] : 0
  let cells = ''
  for (let i = 0; i < 81; i++) {
    const v = o.values[i]
    const r = ROW(i), c = COL(i)
    const given = o.givens[i] !== 0
    const isSel = sel === i
    const related = sel !== null && sel !== undefined && (ROW(sel) === r || COL(sel) === c || BOX(sel) === BOX(i))
    const same = !!selVal && v === selVal
    const wrong = !given && !!v && mistakes && (o.isWrong(i) || !!o.conflicts?.has(i))
    const editor = o.editors?.[i]
    const waveIdx = o.wave?.cells.get(i)
    const cls = cx('sdk-cell',
      c % 3 === 2 && c !== 8 && 'br-thick', c !== 8 && c % 3 !== 2 && 'br',
      r % 3 === 2 && r !== 8 && 'bb-thick', r !== 8 && r % 3 !== 2 && 'bb',
      isSel ? 'is-sel' : same ? 'is-same' : related ? 'is-rel' : '',
      given ? 'is-given' : wrong ? 'is-wrong' : 'is-user',
      waveIdx !== undefined && 'is-wave')
    let inner = ''
    if (v) inner = `<span class="${!given ? 'pop-num' : ''}" ${!given ? `data-key="n${i}-${v}"` : ''}>${v}</span>`
    else if (o.notes[i]) {
      inner = '<span class="sdk-notes">'
      for (let d = 1; d <= 9; d++) inner += `<span class="${selVal === d && noteHas(o.notes[i], d) ? 'is-hl' : ''}">${noteHas(o.notes[i], d) ? d : ''}</span>`
      inner += '</span>'
    }
    if (editor) inner += `<span class="sdk-lock" title="${editor} is editing"></span>`
    cells += `<button class="${cls}" role="gridcell" aria-selected="${isSel}" data-click="${o.click}" data-v="${i}" ${waveIdx !== undefined ? `style="--d:${waveIdx * 35}ms" data-key="w${o.wave.at}-${i}"` : ''}
      aria-label="Row ${r + 1} column ${c + 1}${v ? `, ${v}` : ', empty'}${given ? ', given' : ''}">${inner}</button>`
  }
  return html`<div role="grid" aria-label="Sudoku board" class="${cx('sdk-board', o.disabled && 'is-blurred', o.shake && 'shake')}" style="${themeStyle()}" ${o.shake ? raw(`data-key="sb-${o.shake}"`) : ''}>${raw(cells)}</div>`
}

export function numberPad({ remaining, click, dimCompleted, notesMode }) {
  return html`<div class="numpad" role="group" aria-label="Number pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => {
    const left = remaining[d] ?? 0
    const done = left === 0
    return html`<button class="${cx('num-key', notesMode && 'is-notes', done && 'is-done')}" data-click="${click}" data-v="${d}" ${done && dimCompleted && !notesMode ? raw('disabled') : ''} aria-label="${d}, ${left} remaining">
      <span class="num-left">${left}</span><span class="num-d">${d}</span></button>`
  })}</div>`
}

export function tool({ label, ic, click, disabled, active, badge: b }) {
  return html`<button class="${cx('tool', active && 'is-on')}" data-click="${click}" ${disabled ? raw('disabled') : ''} aria-pressed="${String(!!active)}">${raw(icon(ic, 24))}<span>${label}</span>${b !== undefined && b !== null ? html`<i class="tool-badge">${b}</i>` : ''}</button>`
}
