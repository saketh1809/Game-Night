import { html, raw, on } from '../core/dom.js'
import { icon } from '../icons.js'
import { btn, avatar } from './ui.js'
import { ui } from '../state/ui.js'
import { S } from '../state/settings.js'
import { pwa } from '../lib/pwa.js'
import { connection } from '../lib/socket.js'
import { feedback } from '../lib/feedback.js'

let backFn = null

export function connectionBadge(needsServer = true) {
  const { status, online } = connection.get()
  if (!online) return html`<span class="pill pill-warn" role="status">${raw(icon('wifi-off', 14))}Offline</span>`
  if (status !== 'connected' && needsServer) return html`<span class="pill pill-warn" role="status">${raw(icon('refresh-cw', 14, 'spin'))}Connecting…</span>`
  return html`<span class="pill pill-good" role="status" title="Connected">${raw(icon('wifi', 14))}<span class="hide-xs">Online</span></span>`
}

/** opts: { back: fn, title: html, right: html, needsServer, menu } */
export function topBar(opts = {}) {
  backFn = opts.back ?? null
  const installed = pwa.get().installed
  return html`<header class="topbar safe-top safe-pad ${opts.cls ?? ''}">
    <div class="topbar-inner">
      ${opts.back ? btn({ variant: 'ghost', size: 'icon-sm', icon: 'arrow-left', iconSize: 22, aria: 'Back', click: 'top.back' })
        : html`<a href="/" data-link class="brand"><img src="/static/icons/icon-192.png" alt="" width="32" height="32"><span class="hide-xxs">Game Night</span></a>`}
      ${opts.menu ? btn({ variant: 'ghost', size: 'icon-sm', icon: 'menu', iconSize: 22, aria: 'Game menu', click: 'top.settings' }) : ''}
      <div class="topbar-title">${opts.title ?? ''}</div>
      ${opts.right ?? ''}
      ${connectionBadge(opts.needsServer ?? true)}
      ${!installed && !opts.back ? btn({ variant: 'ghost', size: 'icon-sm', icon: 'download', aria: 'Install app', title: 'Install app', click: 'top.install' }) : ''}
      ${btn({ variant: 'ghost', size: 'icon-sm', icon: 'settings', iconSize: 21, aria: 'Settings', title: 'Settings', click: 'top.settings', cls: 'spin-hover' })}
      ${!opts.back ? html`<button class="avatar-btn" aria-label="Profile" data-click="top.profile">${avatar(S().avatar, 34)}</button>` : ''}
    </div>
  </header>`
}

export const rulesButton = (game) => btn({ variant: 'ghost', size: 'icon-sm', icon: 'info', aria: 'Game rules', title: 'Rules', click: 'top.rules', v: game })

on({
  'top.back': () => { feedback('click'); backFn?.() },
  'top.settings': () => ui.set({ settingsOpen: true }),
  'top.install': () => ui.set({ installOpen: true }),
  'top.profile': () => ui.set({ profileOpen: true }),
  'top.rules': (el) => ui.set({ rulesFor: JSON.parse(el.dataset.v) }),
})
