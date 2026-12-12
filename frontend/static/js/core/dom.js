/**
 * Tiny rendering layer: views return HTML built with the `html` tagged template
 * (interpolations are escaped automatically), and `patch` morphs the live DOM
 * to match. Elements are kept in place, so focus, scroll position and CSS
 * transitions survive re-renders. Events are delegated through data attributes.
 */
import morphdom from '../../vendor/morphdom.js'

export class Raw {
  constructor(s) { this.s = s }
  toString() { return this.s }
}
export const raw = (s) => new Raw(String(s ?? ''))

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export function esc(v) {
  return String(v).replace(/[&<>"']/g, (c) => ESC[c])
}

function fmt(v) {
  if (v === null || v === undefined || v === false || v === true) return ''
  if (v instanceof Raw) return v.s
  if (Array.isArray(v)) return v.map(fmt).join('')
  return esc(v)
}

export function html(strings, ...vals) {
  let out = ''
  for (let i = 0; i < strings.length; i++) {
    out += strings[i]
    if (i < vals.length) out += fmt(vals[i])
  }
  return new Raw(out)
}

/** Join class names, skipping falsy entries. */
export const cx = (...xs) => xs.filter(Boolean).join(' ')

/** style="..." from an object (values are escaped). */
export function sty(obj) {
  return Object.entries(obj).filter(([, v]) => v !== undefined && v !== null && v !== false).map(([k, v]) => `${k}:${v}`).join(';')
}

const keyOf = (n) => (n.nodeType === 1 ? n.getAttribute('data-key') || n.id || undefined : undefined)

export function patch(el, markup) {
  morphdom(el, `<${el.tagName.toLowerCase()}>${markup}</${el.tagName.toLowerCase()}>`, {
    childrenOnly: true,
    getNodeKey: keyOf,
    onBeforeElUpdated(from, to) {
      // Subtrees marked data-static="<id>" are only rebuilt when the id changes (big SVG boards).
      const st = from.getAttribute('data-static')
      if (st && st === to.getAttribute('data-static')) return false
      if (from.hasAttribute('data-keep')) return false
      if (from.isEqualNode(to)) return false
      // keep what the user is typing (state catches up on the input event)
      if (from === document.activeElement && (from.tagName === 'INPUT' || from.tagName === 'TEXTAREA') && from.type !== 'checkbox') {
        to.value = from.value
      }
      return true
    },
    onBeforeNodeDiscarded(node) {
      return !(node.nodeType === 1 && node.hasAttribute('data-persist'))
    },
  })
}

// ---- delegated events ------------------------------------------------------------
const handlers = new Map()

/** Register named handlers: on({ 'home.join': (el, ev) => ... }) */
export function on(map) {
  for (const [k, fn] of Object.entries(map)) handlers.set(k, fn)
}

function dispatch(attr, ev) {
  let el = ev.target instanceof Element ? ev.target.closest(`[${attr}]`) : null
  while (el) {
    if (el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true') return
    const name = el.getAttribute(attr)
    const fn = handlers.get(name)
    if (fn) {
      fn(el, ev)
      return
    }
    el = el.parentElement?.closest(`[${attr}]`)
  }
}

export function installEvents(root = document) {
  root.addEventListener('click', (e) => dispatch('data-click', e))
  root.addEventListener('input', (e) => dispatch('data-input', e))
  root.addEventListener('change', (e) => dispatch('data-change', e))
  root.addEventListener('pointerdown', (e) => dispatch('data-pointerdown', e))
  root.addEventListener('submit', (e) => {
    if (e.target.closest('[data-submit]')) {
      e.preventDefault()
      dispatch('data-submit', e)
    }
  })
}

/** Button press ripple (pure decoration). */
export function installRipples() {
  document.addEventListener('pointerdown', (e) => {
    const b = e.target instanceof Element ? e.target.closest('.btn, .ripple') : null
    if (!b || b.disabled || document.documentElement.dataset.reducedMotion === 'true') return
    const r = b.getBoundingClientRect()
    const s = document.createElement('span')
    const d = Math.max(r.width, r.height) * 2
    s.className = 'ripple-ink'
    s.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`
    s.setAttribute('data-persist', '')
    b.appendChild(s)
    setTimeout(() => s.remove(), 600)
  }, { passive: true })
}

/** Call a registered handler by name (used for Escape-to-close). */
export function callHandler(name, el = document.body, ev = null) {
  handlers.get(name)?.(el, ev)
}
