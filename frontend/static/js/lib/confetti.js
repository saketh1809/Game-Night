import confetti from '../../vendor/confetti.js'
import { S } from '../state/settings.js'

export function celebrate(intensity = 'big') {
  const s = S()
  if (s.animation === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const count = s.animation === 'reduced' || intensity === 'small' ? 60 : 180
  confetti({ particleCount: count, spread: 80, origin: { y: 0.65 }, disableForReducedMotion: true, zIndex: 120 })
  if (intensity === 'big' && s.animation === 'full') {
    setTimeout(() => confetti({ particleCount: 80, angle: 60, spread: 60, origin: { x: 0, y: 0.7 }, zIndex: 120 }), 250)
    setTimeout(() => confetti({ particleCount: 80, angle: 120, spread: 60, origin: { x: 1, y: 0.7 }, zIndex: 120 }), 400)
  }
}

/** A small burst at a screen position (captures, correct answers). */
export function burst(x, y, colors) {
  if (S().animation !== 'full' || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  confetti({ particleCount: 24, spread: 70, startVelocity: 22, ticks: 60, scalar: 0.7, origin: { x: x / innerWidth, y: y / innerHeight }, colors, zIndex: 120 })
}
