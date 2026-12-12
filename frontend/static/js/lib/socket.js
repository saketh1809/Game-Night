/**
 * One Socket.IO connection for the whole app, with acknowledgements,
 * automatic reconnection and hooks for room-state recovery.
 */
import { io } from '../../vendor/socket.io.esm.js'
import { createStore } from '../core/store.js'

export const connection = createStore({ status: 'disconnected', online: navigator.onLine, lastError: null })

class SocketManager {
  constructor() {
    this.socket = null
    this.token = null
    this.listeners = new Map()
    this.reconnectHooks = new Set()
    window.addEventListener('online', () => {
      connection.set({ online: true })
      if (this.socket && !this.socket.connected) this.socket.connect()
    })
    window.addEventListener('offline', () => connection.set({ online: false }))
  }

  connect(token) {
    if (this.socket && this.token === token) return
    this.token = token
    this.socket?.disconnect()
    connection.set({ status: 'connecting' })
    const s = io({
      auth: (cb) => cb({ token: this.token }),
      transports: ['websocket', 'polling'],
      withCredentials: true,
      reconnection: true,
      reconnectionDelay: 500,
      reconnectionDelayMax: 5000,
    })
    this.socket = s
    s.on('connect', () => {
      connection.set({ status: 'connected', lastError: null })
      this.reconnectHooks.forEach((fn) => fn())
    })
    s.on('disconnect', () => connection.set({ status: 'connecting' }))
    s.on('connect_error', (e) => connection.set({ status: 'connecting', lastError: e.message }))
    s.onAny((event, data) => this.listeners.get(event)?.forEach((fn) => fn(data)))
  }

  get connected() {
    return !!this.socket?.connected
  }

  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set())
    this.listeners.get(event).add(fn)
    return () => this.listeners.get(event)?.delete(fn)
  }

  onReconnect(fn) {
    this.reconnectHooks.add(fn)
    return () => this.reconnectHooks.delete(fn)
  }

  emit(event, data = {}, timeoutMs = 8000) {
    const s = this.socket
    if (!s || !s.connected) return Promise.resolve({ ok: false, error: 'Not connected to the game server.', code: 'offline' })
    return new Promise((resolve) => {
      s.timeout(timeoutMs).emit(event, data, (err, ack) => {
        if (err) resolve({ ok: false, error: 'The server did not respond. Check your connection.', code: 'timeout' })
        else resolve(ack ?? { ok: true })
      })
    })
  }
}

export const socketManager = new SocketManager()
