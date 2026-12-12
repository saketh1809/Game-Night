/**
 * Game Night — plain HTML/CSS/JavaScript frontend.
 * No framework and no build step: native ES modules served by Flask.
 */
import { patch, installEvents, installRipples, callHandler } from './core/dom.js'
import { onRender, invalidate } from './core/store.js'
import { route, startRouter, currentRoute } from './core/router.js'
import { settings, applyTheme } from './state/settings.js'
import { initSession } from './state/session.js'
import { wireRoomEvents } from './state/room.js'
import { ui } from './state/ui.js'
import { initPwa } from './lib/pwa.js'
import { preloadSounds } from './lib/feedback.js'
import { globalOverlays } from './components/overlays.js'
import { HomePage } from './pages/home.js'
import { LobbyPage } from './pages/lobby.js'
import { RoomPage } from './pages/room.js'
import { SudokuSoloPage } from './games/sudokuSolo.js'
import { QuickWordPage } from './games/tabooQuick.js'
import { PartyPage } from './games/tabooParty.js'
import { GAME_BY_ID } from './content/games.js'

route('/', HomePage)
route('/play/sudoku/solo', SudokuSoloPage)
route('/play/taboo/quick', QuickWordPage)
route('/play/taboo/party', PartyPage)
route('/play/:game', LobbyPage)
route('/room/:code', RoomPage)

// Track the real visible height (100dvh is unreliable on some phones in landscape).
const setAppHeight = () => document.documentElement.style.setProperty('--app-h', `${window.visualViewport?.height || window.innerHeight}px`)
setAppHeight()
window.addEventListener('resize', setAppHeight)
window.visualViewport?.addEventListener('resize', setAppHeight)

const appEl = document.getElementById('app')
const ovEl = document.getElementById('overlays')
let lastTitle = ''

onRender(() => {
  const r = currentRoute()
  if (!r.page) return
  patch(appEl, `<div class="page-shell" data-key="route-${r.path}">${r.page.render()}</div>`)
  patch(ovEl, `${r.page.overlays?.() ?? ''}${globalOverlays()}`)
  const dialogs = ovEl.querySelectorAll('.dialog-root:not(.is-closing)')
  document.documentElement.classList.toggle('has-dialog', dialogs.length > 0)
  const top = dialogs[dialogs.length - 1]
  if (top && !top.hasAttribute('data-focused')) {
    top.setAttribute('data-focused', '')
    const f = top.querySelector('.dialog-body input:not([disabled]), .dialog-foot .btn-primary, .dialog-foot button, .dialog [tabindex], .dialog button')
    f?.focus({ preventScroll: true })
  }
  const title = pageTitle(r)
  if (title !== lastTitle) { document.title = title; lastTitle = title }
})

function pageTitle(r) {
  if (r.path.startsWith('/room/')) return `Room ${r.params.code} · Game Night`
  if (r.path === '/play/sudoku/solo') return 'Sudoku · Game Night'
  if (r.path.startsWith('/play/taboo/')) return 'Taboo · Game Night'
  if (r.params.game && GAME_BY_ID[r.params.game]) return `${GAME_BY_ID[r.params.game].title} · Game Night`
  return 'Game Night — Play together'
}

// Keyboard: Escape closes the top dialog; otherwise the current page gets the key.
document.addEventListener('keydown', (e) => {
  const dialogs = ovEl.querySelectorAll('.dialog-root[data-esc]:not(.is-closing)')
  if (e.key === 'Escape' && dialogs.length) {
    e.preventDefault()
    callHandler(dialogs[dialogs.length - 1].getAttribute('data-esc'))
    return
  }
  if (ovEl.querySelector('.dialog-root:not(.is-closing)')) return
  const t = e.target
  if (t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
  if (e.altKey) return
  currentRoute().page?.keydown?.(e)
})

settings.subscribe(applyTheme)
matchMedia('(prefers-color-scheme: light)').addEventListener('change', applyTheme)
matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', () => { applyTheme(); invalidate() })

window.addEventListener('pointerdown', () => preloadSounds(['click', 'turn', 'dice', 'step', 'draw', 'discard', 'place', 'invalid']), { once: true, passive: true })
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') invalidate() })

applyTheme()
installEvents()
installRipples()
wireRoomEvents()
initPwa()
startRouter()
initSession()
document.documentElement.classList.add('is-ready')
