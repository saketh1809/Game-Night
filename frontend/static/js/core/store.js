/** Minimal observable stores + one batched render per animation frame. */
const renderers = new Set()
let queued = false

export function onRender(fn) {
  renderers.add(fn)
}

export function invalidate() {
  if (queued) return
  queued = true
  requestAnimationFrame(() => {
    queued = false
    for (const fn of renderers) fn()
  })
}

export function createStore(initial, { persist, version = 1, onChange } = {}) {
  let state = { ...initial }
  if (persist) {
    try {
      const saved = JSON.parse(localStorage.getItem(persist) || 'null')
      if (saved && saved.state) state = { ...state, ...saved.state }
    } catch { /* corrupt storage: ignore */ }
  }
  const subs = new Set()
  const store = {
    get: () => state,
    set(patch) {
      const next = typeof patch === 'function' ? patch(state) : patch
      state = { ...state, ...next }
      if (persist) {
        try { localStorage.setItem(persist, JSON.stringify({ state, version })) } catch { /* private mode */ }
      }
      subs.forEach((fn) => fn(state))
      onChange?.(state)
      invalidate()
    },
    subscribe(fn) {
      subs.add(fn)
      return () => subs.delete(fn)
    },
  }
  return store
}
