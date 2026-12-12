import { createStore } from '../core/store.js'

export const toasts = createStore({ items: [] })
let next = 1

export function toast(message, tone = 'info') {
  const { items } = toasts.get()
  if (items.some((t) => t.message === message && !t.leaving)) return
  const id = next++
  toasts.set({ items: [...items.slice(-3), { id, message, tone }] })
  setTimeout(() => dismissToast(id), tone === 'error' ? 4000 : 2800)
}

export function dismissToast(id) {
  toasts.set((s) => ({ items: s.items.map((t) => (t.id === id ? { ...t, leaving: true } : t)) }))
  setTimeout(() => toasts.set((s) => ({ items: s.items.filter((t) => t.id !== id) })), 220)
}
