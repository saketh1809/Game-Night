import { createStore } from '../core/store.js'

export const GAME_THEMES = {
  rummy: ['Emerald', 'Royal Blue', 'Burgundy'],
  sudoku: ['Classic White', 'Dark Minimal', 'Ocean Blue'],
  ludo: ['Classic', 'Neon', 'Wooden'],
  snakes: ['Classic Board', 'Jungle Adventure', 'Wooden Board'],
  chess: ['Classic Wood', 'Tournament Green', 'Ocean'],
}

export const defaultSettings = {
  sound: true, sfx: true, turnSound: true, volume: 0.7,
  vibration: true,
  tabooCategory: 'all', tabooQuickTimer: 60, theme: 'system', accent: null, boardColor: null, backgroundColor: null, animation: 'full',
  gameThemes: { rummy: 'Emerald', sudoku: 'Classic White', ludo: 'Classic', snakes: 'Classic Board', chess: 'Classic Wood' },
  cardBack: 'classic', tokenStyle: 'classic',
  showHints: true, mistakeHighlight: true, reactions: true, turnNotifications: true,
  sudokuAutoNotes: true, sudokuDimCompleted: true, sudokuHintLimit: 3,
  chessCoords: true, chessFlip: false,
  displayName: '', avatar: 0,
}

// Same localStorage key and shape as the previous app, so saved settings carry over.
export const settings = createStore(defaultSettings, { persist: 'gn-settings', version: 1 })
// keep only the options that still exist (the colour pickers and extra themes were removed)
settings.set((s) => {
  const gameThemes = { ...defaultSettings.gameThemes }
  for (const [g, list] of Object.entries(GAME_THEMES)) if (list.includes(s.gameThemes?.[g])) gameThemes[g] = s.gameThemes[g]
  return { gameThemes, accent: null, boardColor: null, backgroundColor: null, theme: ['system', 'light', 'dark'].includes(s.theme) ? s.theme : 'system' }
})

export const S = () => settings.get()
export const setGameTheme = (game, theme) => settings.set((s) => ({ gameThemes: { ...s.gameThemes, [game]: theme } }))
export const resetSettings = () => settings.set({ ...defaultSettings })

/** Animation speed multiplier: 1 full, 0.5 reduced, 0 off (or OS reduced motion). */
export function motionScale() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return 0
  const a = S().animation
  return a === 'full' ? 1 : a === 'reduced' ? 0.5 : 0
}

export function applyTheme() {
  const s = S()
  const mq = matchMedia('(prefers-color-scheme: light)')
  const t = s.theme === 'system' ? (mq.matches ? 'light' : 'dark') : s.theme
  const root = document.documentElement
  root.dataset.theme = t
  if (s.accent) root.style.setProperty('--accent', s.accent)
  else root.style.removeProperty('--accent')
  if (s.backgroundColor) root.style.setProperty('--bg', s.backgroundColor)
  else root.style.removeProperty('--bg')
  root.dataset.reducedMotion = String(s.animation === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches)
  root.dataset.motion = s.animation
  const meta = document.querySelector('meta[name=theme-color]')
  meta?.setAttribute('content', getComputedStyle(root).getPropertyValue('--surface').trim() || '#111827')
}
