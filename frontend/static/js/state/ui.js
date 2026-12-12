import { createStore } from '../core/store.js'

/** Global UI state: which dialogs are open and the in-game menu actions. */
export const ui = createStore({
  settingsOpen: false,
  settingsTab: 'appearance',
  rulesFor: null,
  installOpen: false,
  profileOpen: false,
  confirm: null,          // { title, body(Raw), confirm, danger, onConfirm }
  nav: null,              // { restart, leave, lobby, rules }
  gameContext: null,
  closing: {},            // dialog key -> true while its exit animation plays
})

/** Close a dialog with its exit animation. */
export function closeDialog(key, patch) {
  ui.set((s) => ({ closing: { ...s.closing, [key]: true } }))
  setTimeout(() => ui.set((s) => ({ ...patch, closing: { ...s.closing, [key]: false } })), 170)
}

export function confirmDialog(opts) {
  ui.set({ confirm: opts })
}
