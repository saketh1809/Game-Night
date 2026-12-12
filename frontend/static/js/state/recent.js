import { createStore } from '../core/store.js'

export const recent = createStore({ items: [] }, { persist: 'gn-recent' })

export function addRecent(e) {
  recent.set((s) => ({ items: [{ ...e, at: Date.now() }, ...s.items.filter((x) => !(x.game === e.game && x.mode === e.mode))].slice(0, 8) }))
}
