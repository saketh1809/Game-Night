import { createStore } from '../core/store.js'
import { Api, authToken } from '../lib/api.js'
import { socketManager } from '../lib/socket.js'
import { settings } from './settings.js'

export const session = createStore({ user: null, status: 'idle', error: null })

export async function initSession() {
  if (session.get().status === 'loading') return
  session.set({ status: 'loading', error: null })
  try {
    const r = await Api.session()
    applySession(r)
    if (!r.user.isGuest) {
      const prefs = await Api.getPrefs().catch(() => null)
      if (prefs?.preferences) settings.set(prefs.preferences)
    }
  } catch {
    session.set({ status: 'offline', error: 'Cannot reach the game server. Offline games still work.' })
    setTimeout(() => { if (session.get().status === 'offline') initSession() }, 8000)
  }
}

export function applySession(r) {
  if (r.accessToken) authToken.set(r.accessToken)
  else if (r.user?.isGuest) authToken.set(null)   // token expired or signed out
  session.set({ user: r.user, status: 'ready', error: null })
  const s = settings.get()
  if (!s.displayName && r.user.displayName !== 'Guest') settings.set({ displayName: r.user.displayName })
  socketManager.connect(r.socketToken)
}

export async function logout() {
  authToken.set(null)
  applySession(await Api.logout())
}

// Registered users: sync preferences to the server (debounced).
let syncTimer
settings.subscribe((st) => {
  const user = session.get().user
  if (!user || user.isGuest) return
  clearTimeout(syncTimer)
  syncTimer = setTimeout(() => Api.putPrefs(st).catch(() => undefined), 1500)
})
