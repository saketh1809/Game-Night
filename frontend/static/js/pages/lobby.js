/** Per-game lobby: choose a mode, settings, then start / create a room. */
import { html, raw, on, cx } from '../core/dom.js'
import { icon } from '../icons.js'
import { topBar, rulesButton } from '../components/topbar.js'
import { gameArt } from '../components/gameArt.js'
import { btn, field, input, segmented, val } from '../components/ui.js'
import { gameSettingsForm, setGameSettingsHandler, DEFAULT_GAME_SETTINGS, DIFFICULTIES } from '../components/gameParts.js'
import { GAME_BY_ID, MODE_ICON } from '../content/games.js'
import { socketManager, connection } from '../lib/socket.js'
import { setRoomCode, applyAck } from '../state/room.js'
import { settings, S } from '../state/settings.js'
import { addRecent } from '../state/recent.js'
import { toast } from '../state/toast.js'
import { ui } from '../state/ui.js'
import { feedback } from '../lib/feedback.js'
import { loadSudokuSave, saveStarted, personalBests } from '../games/sudokuEngine.js'
import { Api } from '../lib/api.js'
import { formatTime } from '../lib/utils.js'
import { navigate } from '../core/router.js'
import { invalidate } from '../core/store.js'

const my = { stats: null }
const st = { game: null, mode: null, settings: {}, bots: 1, locals: ['Player 2'], code: '', busy: false, solo: 'medium' }

setGameSettingsHandler('lobby', (k, v) => { st.settings = { ...st.settings, [k]: v }; feedback('click'); invalidate() })

export const LobbyPage = {
  enter({ game }) {
    if (!GAME_BY_ID[game]) { navigate('/', { replace: true }); return }
    if (st.game !== game) {
      st.game = game
      st.mode = GAME_BY_ID[game].modes[0].id
      st.settings = { ...DEFAULT_GAME_SETTINGS[game] }
      st.bots = game === 'rummy' ? 2 : 1
      st.locals = ['Player 2']
      st.code = ''
    }
    st.busy = false
    ui.set({ gameContext: game })
    Api.stats().then((r) => { my.stats = r; invalidate() }).catch(() => {})
  },
  leave() { ui.set({ gameContext: null }) },
  render() {
    const meta = GAME_BY_ID[st.game]
    if (!meta) return ''
    const game = st.game
    const mode = st.mode
    const modeInfo = meta.modes.find((m) => m.id === mode)
    const serverMode = mode === 'solo' || mode === 'local' || mode === 'online'
    const maxBots = game === 'rummy' ? 5 : game === 'chess' ? 1 : 3
    const offline = connection.get().status !== 'connected'
    const save = game === 'sudoku' ? loadSudokuSave() : null
    const name = S().displayName

    let players = ''
    let rules = ''
    let foot = ''
    if (game === 'sudoku' && mode === 'offline') {
      rules = html`${field('Difficulty', segmented({ value: st.solo, click: 'lobby.solo', cls: 'seg-wrap', options: DIFFICULTIES.map((d) => ({ value: d, label: d[0].toUpperCase() + d.slice(1) })) }))}
        <p class="small muted">Notes, hints, undo and a mistake checker. Your puzzle saves automatically on this device.</p>`
      foot = html`${saveStarted(save) ? btn({ variant: 'secondary', size: 'lg', label: `Resume ${save.difficulty} · ${save.progress}%`, click: 'lobby.resume' }) : ''}
        ${btn({ size: 'lg', cls: 'start-btn', icon: 'play', label: 'New puzzle', click: 'lobby.offline' })}`
    } else if (game === 'taboo' && (mode === 'quick' || mode === 'party')) {
      rules = html`<p class="muted lead">${mode === 'quick' ? 'One big card at a time. Tap Correct or Pass to score it and get the next word, with an optional timer (preset or custom length). Works offline.' : 'Two teams share this device. Hand the phone to the clue giver each turn; the other team watches for forbidden words. Works offline.'}</p>`
      foot = btn({ size: 'lg', cls: 'start-btn', icon: 'play', label: mode === 'quick' ? 'Start Quick Words' : 'Set up teams', click: 'lobby.offline' })
    }
    if (serverMode) {
      players = html`${mode !== 'local' ? field('Your name', input({ value: name, maxLength: 20, placeholder: 'Enter your name', input: 'lobby.name', aria: 'Your name' })) : ''}
        ${mode === 'solo' && maxBots > 1 ? field('Computer players', html`<div class="row-3">
          ${btn({ variant: 'secondary', size: 'icon', icon: 'minus', aria: 'Fewer', click: 'lobby.bots', v: -1, disabled: st.bots <= 1 })}
          <span class="counter" data-key="bots-${st.bots}">${st.bots}</span>
          ${btn({ variant: 'secondary', size: 'icon', icon: 'plus', aria: 'More', click: 'lobby.bots', v: 1, disabled: st.bots >= maxBots })}
          <span class="small muted">${st.bots + 1} players at the table</span></div>`) : ''}
        ${mode === 'local' ? field(game === 'chess' ? 'Player names' : 'Players on this device', html`<div class="stack-2">
          ${input({ value: name, maxLength: 20, placeholder: 'Player 1', input: 'lobby.name', aria: 'Player 1' })}
          ${st.locals.map((n, i) => html`<div class="row-2 slide-in" data-key="local-${i}">${input({ value: n, maxLength: 20, aria: `Player ${i + 2}`, input: `lobby.local.${i}` })}${st.locals.length > 1 ? btn({ variant: 'ghost', size: 'icon', icon: 'x', aria: 'Remove player', click: 'lobby.removeLocal', v: i }) : ''}</div>`)}
          ${st.locals.length < (game === 'chess' ? 1 : 3) ? btn({ variant: 'secondary', size: 'sm', icon: 'plus', label: 'Add player', click: 'lobby.addLocal' }) : ''}</div>`) : ''}
        ${mode === 'online' ? html`<div class="online-note">${raw(icon('share-2', 18))}<span>You get a room code and an invite link to share.${game === 'chess' ? ' Anyone who joins after both seats are taken watches the game live.' : ''}</span></div>
          <form class="join-inline" data-submit="lobby.join">${field('Or join a room', html`<div class="row-2">${input({ placeholder: 'Room code', value: st.code, maxLength: 8, input: 'lobby.code', cls: 'code-input', aria: 'Room code' })}${btn({ type: 'submit', variant: 'secondary', label: game === 'chess' ? 'Join / watch' : 'Join', disabled: st.code.trim().length < 4 })}</div>`)}</form>` : ''}`
      rules = gameSettingsForm({ game, mode, value: st.settings, ctx: 'lobby' })
      foot = html`${btn({ size: 'lg', cls: 'start-btn', icon: 'play', label: mode === 'online' ? 'Create private room' : 'Start game', click: 'lobby.create', disabled: st.busy || offline })}
        ${offline ? html`<p class="small text-warn">This mode needs the game server. Waiting for a connection…</p>` : ''}`
    }
    const bg = { ludo: 'ludo', rummy: 'rummy', snakes: 'snakes', chess: 'chess', taboo: 'taboo' }[game] ?? 'hero'

    return html`<div class="lobby-page" style="--lobby-bg:url(/static/img/bg/${bg}.svg);--hue:${meta.hue}">
    ${topBar({ back: () => navigate('/'), title: meta.title, right: rulesButton(game), needsServer: serverMode, cls: 'topbar-glass' })}
    <main class="lobby-main safe-pad">
      <div class="lobby-wrap">
        <header class="lobby-hero">
          <div class="lobby-art">${raw(gameArt(game))}</div>
          <div class="lobby-intro">
            <span class="lobby-badge">${raw(icon('users', 14))}${meta.players}</span>
            <h1 class="lobby-title">${meta.title}</h1>
            <p class="lobby-desc">${meta.description}</p>
          </div>
        </header>
        <div class="mode-row" role="radiogroup" aria-label="Game mode" style="--n:${meta.modes.length}">
          ${meta.modes.map((m, i) => html`<button role="radio" aria-checked="${mode === m.id}" class="${cx('mode-tile', mode === m.id && 'is-on')}" style="--i:${i}" data-click="lobby.mode" data-v="${JSON.stringify(m.id)}">
            <span class="mode-ic">${raw(icon(MODE_ICON[m.id] ?? 'play', 24))}</span>
            <span class="mode-txt"><span class="mode-label">${m.label}</span><span class="mode-hint">${m.hint}</span></span>
            <span class="mode-check">${raw(icon('check', 16))}</span></button>`)}
        </div>
        <section class="setup-card panel-anim" data-key="panel-${mode}">
          <div class="${cx('setup-cols', !players && 'is-single')}">
            ${players ? html`<div class="setup-col"><h2 class="setup-h">${raw(icon('user', 18))}${modeInfo?.label}</h2>${players}</div>` : ''}
            <div class="setup-col"><h2 class="setup-h">${raw(icon('settings', 18))}${players ? 'Game rules' : modeInfo?.label}</h2>${rules}</div>
          </div>
          <div class="setup-foot">${foot}</div>
        </section>
        ${myRecord(game)}
      </div>
    </main></div>`
  },
}

/** This game's own record: Sudoku best times, plus your online (multiplayer) results. */
function myRecord(game) {
  const items = []
  if (game === 'sudoku') {
    const local = personalBests()
    const best = {}
    for (const d of DIFFICULTIES) {
      const server = my.stats?.personalBests?.find((b) => b.gameType === 'sudoku' && b.category === d)?.value
      const v = [local[d], server].filter((x) => typeof x === 'number')
      if (v.length) best[d] = Math.min(...v)
    }
    const keys = Object.keys(best)
    items.push(html`<div class="rec-item">${raw(icon('timer', 18))}<div><div class="rec-label">Best times</div><div class="rec-row">${keys.length ? keys.map((d) => html`<span class="rec-chip"><span class="cap">${d}</span> <b>${formatTime(best[d])}</b></span>`) : html`<span class="muted small">Finish a puzzle to set your first best time.</span>`}</div></div></div>`)
  }
  if (GAME_BY_ID[game].modes.some((m) => m.id === 'online')) {
    const x = my.stats?.stats?.[game]
    items.push(html`<div class="rec-item">${raw(icon('globe', 18))}<div><div class="rec-label">Your multiplayer games</div><div class="rec-row">${x?.played
      ? html`<span class="rec-chip">Played <b>${x.played}</b></span><span class="rec-chip">Won <b>${x.won}</b></span><span class="rec-chip">Best streak <b>${x.bestStreak}</b></span>`
      : html`<span class="muted small">Play a game with friends and your results show here.</span>`}</div></div></div>`)
  }
  return items.length ? html`<section class="lobby-record">${items}</section>` : ''
}

async function create() {
  const name = S().displayName
  if (!name.trim()) { toast('Enter your name first', 'error'); document.querySelector('[data-input="lobby.name"]')?.focus(); return }
  st.busy = true
  invalidate()
  feedback('click')
  const ack = await socketManager.emit('create_room', {
    gameType: st.game, mode: st.mode, name, avatar: S().avatar, settings: st.game === 'taboo' ? { ...st.settings, category: S().tabooCategory ?? 'all' } : st.settings,
    bots: st.mode === 'solo' ? st.bots : 0,
    localPlayers: st.mode === 'local' ? st.locals : [],
  })
  st.busy = false
  invalidate()
  if (!ack.ok || !ack.room) { toast(ack.error ?? 'Could not create the room', 'error'); return }
  setRoomCode(ack.room.code)
  applyAck(ack)
  addRecent({ game: st.game, mode: st.mode })
  navigate(`/room/${ack.room.code}`)
}

on({
  'lobby.mode': (el) => { feedback('click'); st.mode = val(el); invalidate() },
  'lobby.solo': (el) => { st.solo = val(el); invalidate() },
  'lobby.name': (el) => settings.set({ displayName: el.value }),
  'lobby.bots': (el) => { st.bots = Math.max(1, Math.min(st.game === 'rummy' ? 5 : st.game === 'chess' ? 1 : 3, st.bots + val(el))); feedback('click'); invalidate() },
  'lobby.addLocal': () => { st.locals = [...st.locals, `Player ${st.locals.length + 2}`]; invalidate() },
  'lobby.removeLocal': (el) => { const i = val(el); st.locals = st.locals.filter((_, j) => j !== i); invalidate() },
  'lobby.local.0': (el) => { st.locals[0] = el.value },
  'lobby.local.1': (el) => { st.locals[1] = el.value },
  'lobby.local.2': (el) => { st.locals[2] = el.value },
  'lobby.code': (el) => { st.code = el.value.toUpperCase(); el.value = st.code; invalidate() },
  'lobby.join': () => { if (st.code.trim()) navigate(`/room/${st.code.trim().toUpperCase()}`) },
  'lobby.create': create,
  'lobby.resume': () => navigate('/play/sudoku/solo?resume=1'),
  'lobby.offline': () => {
    feedback('click')
    addRecent({ game: st.game, mode: st.mode })
    if (st.game === 'sudoku') navigate(`/play/sudoku/solo?difficulty=${st.solo}`)
    if (st.game === 'taboo') navigate(`/play/taboo/${st.mode}`)
  },
})
