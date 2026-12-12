/** Current room: summary, per-player game view, results, reactions and socket wiring. */
import { createStore, invalidate } from '../core/store.js'
import { S } from './settings.js'
import { socketManager } from '../lib/socket.js'
import { feedback } from '../lib/feedback.js'
import { uid } from '../lib/utils.js'
import { toast } from './toast.js'

const empty = { code: null, room: null, state: null, results: null, reactions: [], closed: null }
export const roomStore = createStore(empty)
export const R = () => roomStore.get()

export function setRoomCode(code) {
  if (code !== R().code) roomStore.set({ ...empty, code })
}
export function applyAck(ack) {
  if (ack.room && ack.room.code === R().code) roomStore.set({ room: ack.room })
  if (ack.state !== undefined) roomStore.set({ state: ack.state ?? null, results: ack.state?.results ?? null })
}
export function clearRoom() {
  roomStore.set({ ...empty })
}

const gameEventHandlers = new Set()
export function onGameEvent(fn) {
  gameEventHandlers.add(fn)
  return () => gameEventHandlers.delete(fn)
}

let wired = false
export function wireRoomEvents() {
  if (wired) return
  wired = true
  socketManager.on('room_updated', (room) => {
    if (room.code === R().code) roomStore.set({ room })
  })
  socketManager.on('game_state_updated', (state) => {
    const cur = R().state
    if (cur && state.version < cur.version && state.gameType === cur.gameType) return // stale
    roomStore.set({ state, results: state.results })
  })
  socketManager.on('game_event', (e) => gameEventHandlers.forEach((fn) => fn(e)))
  socketManager.on('game_completed', (d) => roomStore.set({ results: d.results }))
  socketManager.on('room_closed', (d) => { if (d.code === R().code) roomStore.set({ closed: d.reason }) })
  socketManager.on('player_reaction', (r) => {
    roomStore.set((s) => ({ reactions: [...s.reactions.filter((x) => Date.now() - x.at < 4000), { ...r, at: Date.now() }] }))
    if (S().reactions) feedback('reaction')
    setTimeout(invalidate, 2700)   // let the bubble disappear
  })
  socketManager.on('player_joined', (d) => { feedback('join'); toast(`${d.name} joined`) })
  socketManager.on('player_left', (d) => toast(`${d.name} left`))
  socketManager.on('player_disconnected', (d) => toast(`${d.name} lost connection…`))
  socketManager.on('player_reconnected', (d) => { if (d.id !== R().room?.you) toast(`${d.name} is back`, 'success') })
  socketManager.on('rematch_requested', (d) => toast(`${d.name} wants a rematch (${d.count}/${d.needed})`))
  socketManager.on('host_changed', (d) => {
    const room = R().room
    if (room && d.hostId === room.you) toast('You are now the host', 'success')
  })
  socketManager.on('game_started', () => feedback('start'))
  socketManager.onReconnect(() => { if (R().code) syncRoom(R().code) })
}

export async function syncRoom(code) {
  const ack = await socketManager.emit('request_state_sync', { code })
  if (ack.ok) applyAck(ack)
  return ack
}

export async function roomEmit(event, data = {}) {
  const ack = await socketManager.emit(event, { code: R().code, ...data })
  if (!ack.ok && ack.error) toast(ack.error, 'error')
  return ack
}

/** Send a game action with a unique id, so a retry is never applied twice. */
export async function sendAction(action, seatId) {
  const { code, state } = R()
  const ack = await socketManager.emit('game_action', {
    code, action, seatId: seatId ?? undefined, actionId: uid(), expectedVersion: state?.version,
  })
  if (!ack.ok) {
    feedback('invalid', 'invalid')
    if (ack.error) toast(ack.error, 'error')
    if (ack.code === 'timeout' && code) syncRoom(code)
  }
  return ack
}

export function seatList(state) {
  const g = state?.game
  return g?.seats ?? g?.players ?? []
}
