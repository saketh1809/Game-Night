/** History-API router. Pages: { enter(params, query), leave(), render(), guard?() }.
 *  guard() returns a function ask(proceed) when leaving needs confirmation (e.g. a game in progress). */
import { invalidate } from './store.js'

const routes = []
let current = { page: null, params: {}, path: null, query: new URLSearchParams() }
let seq = 0

export function route(pattern, page) {
  const keys = []
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)' }) + '/?$')
  routes.push({ re, keys, page })
}

export const currentRoute = () => current

function resolve() {
  const path = location.pathname
  for (const r of routes) {
    const m = path.match(r.re)
    if (m) return { page: r.page, params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])), path }
  }
  return null
}

let bypass = false
const here = () => location.pathname + location.search

/** Ask the current page before leaving it. Returns true if navigation was held back. */
function held(target) {
  if (bypass) return false
  const ask = current.page?.guard?.()
  if (!ask) return false
  ask(() => { bypass = true; try { navigate(target) } finally { bypass = false } })
  return true
}

function go() {
  const hit = resolve()
  if (!hit) { history.replaceState(null, '', '/'); return go() }
  const prev = current
  if (prev.page && prev.page !== hit.page) prev.page.leave?.()
  current = { ...hit, query: new URLSearchParams(location.search), url: here(), seq: ++seq }
  if (prev.page !== hit.page || prev.path !== hit.path || prev.query?.toString() !== current.query.toString()) {
    hit.page.enter?.(hit.params, current.query)
  }
  window.scrollTo({ top: 0 })
  invalidate()
}

export function navigate(to, { replace = false, force = false } = {}) {
  if (to === here()) return
  if (!force && held(to)) return
  if (replace) history.replaceState(null, '', to)
  else history.pushState(null, '', to)
  go()
}

export function startRouter() {
  window.addEventListener('popstate', () => {
    const target = here()
    if (current.url && target !== current.url && current.page?.guard?.()) {
      history.pushState(null, '', current.url)      // undo the browser's back step until confirmed
      held(target)
      return
    }
    go()
  })
  // closing the tab would lose progress that only lives on this page (server games survive a reload)
  window.addEventListener('beforeunload', (e) => { if (current.page?.unsafeUnload?.()) { e.preventDefault(); e.returnValue = '' } })
  document.addEventListener('click', (e) => {
    const a = e.target instanceof Element ? e.target.closest('a[data-link]') : null
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button > 0 || e.target.closest('[data-no-nav]')) return
    e.preventDefault()
    navigate(a.getAttribute('href'))
  })
  go()
}
