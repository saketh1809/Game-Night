import { html, raw, on, cx } from '../core/dom.js'
import { icon } from '../icons.js'
import { topBar } from '../components/topbar.js'
import { gameArt } from '../components/gameArt.js'
import { btn, badge, input, skeleton } from '../components/ui.js'
import { GAMES, GAME_BY_ID } from '../content/games.js'
import { Api } from '../lib/api.js'
import { session } from '../state/session.js'
import { S } from '../state/settings.js'
import { ui } from '../state/ui.js'
import { pwa } from '../lib/pwa.js'
import { loadSudokuSave, saveStarted, clearSudokuSave } from '../games/sudokuEngine.js'
import { feedback } from '../lib/feedback.js'
import { navigate } from '../core/router.js'
import { invalidate } from '../core/store.js'

const st = { rooms: null, code: '', fetchedFor: null }
const DISMISS_KEY = 'gn-dismissed-rooms'
const dismissed = () => { try { return JSON.parse(localStorage.getItem(DISMISS_KEY) ?? '[]') } catch { return [] } }
const removeBtn = (v, label) => html`<button class="continue-x" data-no-nav data-click="home.dismiss" data-v="${v}" aria-label="Remove ${label}" title="Remove">${raw(icon('x', 14))}</button>`

function fetchRooms() {
  const status = session.get().status
  if (status === 'ready' && st.fetchedFor !== 'ready') {
    st.fetchedFor = 'ready'
    Api.myRooms().then((r) => { st.rooms = r.rooms }).catch(() => { st.rooms = [] }).finally(invalidate)
  } else if (status === 'offline') st.rooms = []
}

export const HomePage = {
  enter() { st.fetchedFor = null; st.rooms = null; fetchRooms() },
  render() {
    fetchRooms()
    const status = session.get().status
    const name = S().displayName
    const save = loadSudokuSave()
    const rooms = (st.rooms ?? []).filter((r) => !dismissed().includes(r.code))
    const hour = new Date().getHours()
    const greet = hour < 5 ? 'Late night game?' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
    return html`<div class="home-bg">${topBar({ cls: 'topbar-home' })}
    <main class="page safe-pad container">
      <section class="hero">
        <div class="hero-glow" aria-hidden="true"></div>
        <p class="eyebrow">${raw(icon('sparkles', 14))} ${greet}</p>
        <h1 class="hero-title">${name ? html`Hey <span class="grad-text">${name}</span>, ready to play?` : html`Game night, <span class="grad-text">any night.</span>`}</h1>
        <p class="hero-sub muted">Six classic games, one place. Play solo, pass one phone around, or send friends a room link — it works the same on phones, tablets and computers.</p>
      </section>

      ${saveStarted(save) || rooms.length ? html`<section class="mb-8">
        <h2 class="h-sec">Continue playing</h2>
        <div class="hscroll no-scrollbar">
          ${saveStarted(save) ? html`<a href="/play/sudoku/solo?resume=1" data-link class="continue-card lift">${raw(gameArt('sudoku', 'thumb'))}<div><div class="bold">Sudoku · <span class="cap">${save.difficulty}</span></div><div class="tiny muted">${save.progress}% done · on this device</div><div class="mini-bar"><span style="width:${save.progress}%"></span></div></div>${removeBtn('sudoku', 'saved Sudoku')}</a>` : ''}
          ${rooms.map((r) => html`<a href="/room/${r.code}" data-link class="continue-card lift">${raw(gameArt(r.gameType, 'thumb'))}<div><div class="bold">${GAME_BY_ID[r.gameType]?.title}</div><div class="tiny muted">Room <span class="mono">${r.code}</span> · ${r.status === 'playing' ? 'in progress' : r.status} · ${r.players} players</div></div><span class="live-dot" title="Live"></span>${removeBtn(r.code, `room ${r.code}`)}</a>`)}
        </div></section>` : ''}

      <section>
        <h2 class="h-sec">Games</h2>
        <div class="game-grid">
          ${GAMES.map((g, i) => html`<article class="game-card" style="--i:${i};--hue:${g.hue}" data-tilt>
            <a href="/play/${g.id}" data-link data-click="home.pick" aria-label="Play ${g.title}">
              <div class="game-card-art">${raw(gameArt(g.id))}<span class="hue-bar"></span></div>
              <div class="game-card-body">
                <div class="row-between-start">
                  <div><h3 class="game-title">${g.title}</h3><p class="game-tag">${g.tagline}</p></div>
                  <span class="play-fab">${raw(icon('play', 20))}</span>
                </div>
                <p class="small muted">${g.description}</p>
                <div class="row-wrap pt-1">${badge(html`${raw(icon('users', 12))}${g.players}`)}${g.solo ? badge(html`${raw(icon('user', 12))}Solo`) : ''}${g.multiplayer ? badge(html`${raw(icon('wifi', 12))}Multiplayer`) : ''}</div>
              </div>
            </a>
          </article>`)}
        </div>
      </section>

      <p class="footnote">Free to play. No real-money games, bets or purchases.</p>
    </main></div>`
  },
}

on({
  'home.code': (el) => { st.code = el.value.toUpperCase(); el.value = st.code; invalidate() },
  'home.join': () => { const c = st.code.trim().toUpperCase(); if (c.length >= 4) navigate(`/room/${c}`) },
  'home.pick': () => feedback('click'),
  'home.dismiss': (el, e) => {
    e.preventDefault(); e.stopPropagation()
    const v = el.dataset.v
    if (v === 'sudoku') clearSudokuSave()
    else localStorage.setItem(DISMISS_KEY, JSON.stringify([...dismissed(), v].slice(-50)))
    feedback('click')
    invalidate()
  },
})

// subtle 3D tilt on game cards (pointer devices only)
document.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse' || document.documentElement.dataset.reducedMotion === 'true') return
  const card = e.target instanceof Element ? e.target.closest('[data-tilt]') : null
  document.querySelectorAll('[data-tilt].is-tilting').forEach((c) => { if (c !== card) { c.classList.remove('is-tilting'); c.style.removeProperty('--rx'); c.style.removeProperty('--ry') } })
  if (!card) return
  const r = card.getBoundingClientRect()
  const x = (e.clientX - r.left) / r.width - 0.5
  const y = (e.clientY - r.top) / r.height - 0.5
  card.classList.add('is-tilting')
  card.style.setProperty('--rx', `${(-y * 6).toFixed(2)}deg`)
  card.style.setProperty('--ry', `${(x * 8).toFixed(2)}deg`)
  card.style.setProperty('--mx', `${((x + 0.5) * 100).toFixed(1)}%`)
  card.style.setProperty('--my', `${((y + 0.5) * 100).toFixed(1)}%`)
}, { passive: true })
