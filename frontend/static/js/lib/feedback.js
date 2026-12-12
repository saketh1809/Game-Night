/** Sound effects (Web Audio, with an <audio> fallback) and haptics (Vibration API). */
import { S } from '../state/settings.js'

let ctx = null
let gain = null
const buffers = new Map()
const loading = new Map()

function audioCtx() {
  if (ctx) return ctx
  const AC = window.AudioContext || window.webkitAudioContext
  if (!AC) return null
  ctx = new AC()
  gain = ctx.createGain()
  gain.connect(ctx.destination)
  return ctx
}

function load(name) {
  if (buffers.has(name) || loading.has(name)) return loading.get(name)
  const c = audioCtx()
  if (!c) return null
  const p = fetch(`/static/sounds/${name}.mp3`)
    .then((r) => r.arrayBuffer())
    .then((b) => new Promise((res, rej) => c.decodeAudioData(b, res, rej)))
    .then((buf) => { buffers.set(name, buf); return buf })
    .catch(() => null)
  loading.set(name, p)
  return p
}

// Browsers unlock audio only after a user gesture.
const unlock = () => {
  const c = audioCtx()
  if (c && c.state === 'suspended') c.resume()
}
window.addEventListener('pointerdown', unlock, { passive: true })
window.addEventListener('keydown', unlock)

export function playSound(name, opts = {}) {
  const s = S()
  if (!s.sound || !s.sfx) return
  if (opts.turn && !s.turnSound) return
  const c = audioCtx()
  if (!c) {
    try { const a = new Audio(`/static/sounds/${name}.mp3`); a.volume = s.volume; void a.play() } catch { /* blocked */ }
    return
  }
  gain.gain.value = s.volume
  const play = (buf) => {
    if (!buf || c.state !== 'running') return
    const src = c.createBufferSource()
    src.buffer = buf
    src.connect(gain)
    src.start()
  }
  const buf = buffers.get(name)
  if (buf) play(buf)
  else load(name)?.then(play)
}

export function preloadSounds(names) {
  names.forEach(load)
}

export const HAPTICS = {
  turn: [30, 60, 30],
  dice: [15],
  invalid: [60, 40, 60],
  select: [8],
  capture: [40, 30, 80],
  complete: [50, 50, 50, 50, 120],
}

export const canVibrate = () => typeof navigator.vibrate === 'function'

export function vibrate(kind) {
  if (!S().vibration || !canVibrate()) return
  try { navigator.vibrate(HAPTICS[kind]) } catch { /* needs a gesture on some browsers */ }
}

export function feedback(sound, haptic, opts) {
  if (sound) playSound(sound, opts)
  if (haptic) vibrate(haptic)
}
