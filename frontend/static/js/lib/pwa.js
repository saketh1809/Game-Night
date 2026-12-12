/** Install prompt and service-worker updates (hand-written worker at /sw.js). */
import { createStore } from '../core/store.js'

export const pwa = createStore({ installEvent: null, installed: false, needRefresh: false, offlineReady: false })
let waiting = null

export function isStandalone() {
  return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true
}

export function platform() {
  const ua = navigator.userAgent
  if (/iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios'
  if (/android/i.test(ua)) return 'android'
  return 'desktop'
}

export async function promptInstall() {
  const ev = pwa.get().installEvent
  if (!ev) return false
  await ev.prompt()
  const choice = await ev.userChoice
  pwa.set({ installEvent: null, installed: choice.outcome === 'accepted' })
  return choice.outcome === 'accepted'
}

export function applyUpdate() {
  if (waiting) waiting.postMessage({ type: 'SKIP_WAITING' })
  else location.reload()
}

export function initPwa() {
  pwa.set({ installed: isStandalone() })
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    pwa.set({ installEvent: e })
  })
  window.addEventListener('appinstalled', () => pwa.set({ installed: true, installEvent: null }))
  // The offline service worker runs in production; in development it would cache files you are editing.
  const env = document.documentElement.dataset.env
  if (!('serviceWorker' in navigator) || (env !== 'production' && !location.search.includes('sw=1'))) return
  let reloading = false
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return
    reloading = true
    location.reload()
  })
  navigator.serviceWorker.register('/sw.js', { scope: '/' }).then((reg) => {
    const track = (w) => {
      if (!w) return
      w.addEventListener('statechange', () => {
        if (w.state === 'installed') {
          if (navigator.serviceWorker.controller) { waiting = w; pwa.set({ needRefresh: true }) }
          else pwa.set({ offlineReady: true })
        }
      })
    }
    if (reg.waiting && navigator.serviceWorker.controller) { waiting = reg.waiting; pwa.set({ needRefresh: true }) }
    track(reg.installing)
    reg.addEventListener('updatefound', () => track(reg.installing))
    setInterval(() => reg.update().catch(() => undefined), 30 * 60 * 1000)
  }).catch(() => undefined)
}
