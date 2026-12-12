/** /room/:code — join form, waiting room (lobby) and the live game board. */
import { html, raw, on, cx } from '../core/dom.js'
import { icon } from '../icons.js'
import { topBar, rulesButton } from '../components/topbar.js'
import { btn, field, input, segmented, badge, skeleton, avatar, val } from '../components/ui.js'
import { gameSettingsForm, setGameSettingsHandler, reactionBubble, reactionPicker } from '../components/gameParts.js'
import { resultsDialog, watchResults, resetResults } from '../components/results.js'
import { GAME_BY_ID } from '../content/games.js'
import { socketManager, connection } from '../lib/socket.js'
import { roomStore, R, setRoomCode, applyAck, clearRoom, syncRoom, roomEmit, onGameEvent } from '../state/room.js'
import { settings, S } from '../state/settings.js'
import { ui, confirmDialog } from '../state/ui.js'
import { toast } from '../state/toast.js'
import { feedback } from '../lib/feedback.js'
import { navigate } from '../core/router.js'
import { invalidate } from '../core/store.js'
import { RummyBoard } from '../games/rummy.js'
import { LudoBoard } from '../games/ludo.js'
import { SnakesBoard } from '../games/snakes.js'
import { SudokuOnlineBoard } from '../games/sudokuOnline.js'
import { TabooOnlineBoard } from '../games/tabooOnline.js'
import { ChessBoard } from '../games/chess.js'
import { Api } from '../lib/api.js'

const BOARDS = { rummy: RummyBoard, ludo: LudoBoard, snakes: SnakesBoard, sudoku: SudokuOnlineBoard, taboo: TabooOnlineBoard, chess: ChessBoard }

const st = { code: null, needJoin: false, error: null, syncedOn: null, joinBusy: false, copied: false, prevTurn: false, banner: 0, activeBoard: null, navKey: '', joinGame: null }

onGameEvent((e) => st.activeBoard?.onEvent?.(e))
roomStore.subscribe(() => { if (st.code) watchResults() })
setGameSettingsHandler('room', (k, v) => {
  const room = R().room
  if (!room) return
  roomEmit('update_settings', { settings: { ...room.settings, [k]: v } })
})

function trySync() {
  const status = connection.get().status
  if (!st.code || status !== 'connected') { if (status !== 'connected') st.syncedOn = null; return }
  const key = `${st.code}:${socketManager.socket?.id}`
  if (st.syncedOn === key) return
  st.syncedOn = key
  syncRoom(st.code).then((ack) => {
    if (ack.ok) { st.needJoin = false; st.error = null }
    else if (ack.error?.includes('not in that room')) {
      st.needJoin = true
      if (!st.joinGame) Api.roomPreview(st.code).then((d) => { st.joinGame = d.room?.gameType; invalidate() }).catch(() => {})
    }
    else st.error = ack.error ?? 'Could not load the room'
    invalidate()
  })
}
connection.subscribe(trySync)

async function leave() {
  const game = R().room?.gameType
  await roomEmit('leave_room')
  clearRoom()
  navigate(game ? `/play/${game}` : '/', { force: true })
}

const inGame = () => { const room = R().room; return room?.status === 'playing' && !room.spectating }

/** "Are you sure you want to exit?" for any unfinished game; proceed() runs after leaving the room. */
function confirmExit(proceed) {
  const room = R().room
  const online = room.mode === 'online'
  confirmDialog({
    title: 'Are you sure you want to exit?', danger: true, confirm: 'Exit game', cancel: 'Keep playing',
    onConfirm: async () => { await roomEmit('leave_room'); clearRoom(); proceed() },
    body: online
      ? html`This game is not finished. ${room.leavePolicy}<br><br>Closing the tab instead only disconnects you for now: you can come back with the same link within a few minutes.`
      : html`This game is not finished yet. If you exit now, this game ends and your progress is lost.`,
  })
}
function requestLeave() {
  const game = R().room?.gameType
  if (inGame()) confirmExit(() => navigate(game ? `/play/${game}` : '/', { force: true }))
  else leave()
}

function syncNav(room) {
  const key = room ? `${room.status}|${room.hostId}|${room.you}|${room.mode}` : ''
  if (key === st.navKey) return
  st.navKey = key
  if (!room) { ui.set({ nav: null, gameContext: null }); return }
  ui.set({
    gameContext: room.gameType,
    nav: {
      rules: room.gameType,
      leave: requestLeave,
      lobby: room.hostId === room.you && room.status === 'finished' ? () => roomEmit('return_to_lobby') : undefined,
      restart: room.mode !== 'online' && room.status !== 'lobby' ? () => roomEmit('rematch_requested', { force: true }) : undefined,
    },
  })
}

export const RoomPage = {
  enter({ code }) {
    st.code = code.toUpperCase()
    st.joinGame = null
    st.needJoin = false
    st.error = null
    st.syncedOn = null
    st.prevTurn = false
    resetResults()
    setRoomCode(st.code)
    Object.values(BOARDS).forEach((b) => b.reset?.())
    trySync()
  },
  leave() {
    st.code = null
    st.activeBoard = null
    st.navKey = 'x'
    ui.set({ nav: null, gameContext: null })
  },
  keydown(e) { return st.activeBoard?.keydown?.(e) },
  guard() { return inGame() ? confirmExit : null },
  overlays() {
    const { room, state } = R()
    if (!room || room.status === 'lobby') return ''
    const banner = st.banner && Date.now() - st.banner < 1400
    return html`${room.mode === 'online' ? html`<div class="fab-wrap">${reactionPicker()}</div>` : ''}
      ${banner ? html`<div class="turn-banner" data-key="tb-${st.banner}" aria-live="assertive"><span>${raw(icon('zap', 22))}Your turn!</span></div>` : ''}
      ${state ? resultsDialog() : ''}`
  },
  render() {
    const { room, state, closed } = R()
    const shell = (body) => html`${topBar({ back: () => navigate('/') })}<main class="page px-4">${body}</main>`
    if (closed) {
      return shell(html`<div class="empty-state"><h2 class="h1">This room has closed</h2><p class="muted mt-2">${closed === 'expired' ? 'It was inactive for too long.' : 'Everyone left.'}</p><div class="mt-6">${btn({ label: 'Back home', click: 'room.home' })}</div></div>`)
    }
    if (st.needJoin) return joinForm()
    if (st.error) return shell(html`<div class="empty-state"><h2 class="h-sec">${st.error}</h2><div class="mt-6">${btn({ label: 'Back home', click: 'room.home' })}</div></div>`)
    if (!room) {
      return shell(html`<div class="loading-wrap stack-3">
        ${connection.get().status !== 'connected' ? html`<p class="row-2 center-x muted">${raw(icon('wifi-off', 18))}Connecting to the game server… (a sleeping free server can take ~50 s to wake up)</p>` : ''}
        ${skeleton('h-10')}${skeleton('h-40')}${skeleton('h-24')}</div>`)
    }
    syncNav(room)

    // "Your turn" banner + sound
    const myTurn = !!state && state.status === 'playing' && state.turn.some((t) => state.controlledSeats.includes(t))
    if (myTurn && !st.prevTurn && S().turnNotifications && (room.mode === 'online' || room.mode === 'solo')) {
      feedback('turn', 'turn', { turn: true })
      if (room.gameType !== 'sudoku') { st.banner = Date.now(); setTimeout(invalidate, 1450) }
    }
    st.prevTurn = myTurn

    const extra = room.status !== 'lobby' && state ? BOARDS[room.gameType]?.headerExtra?.(state) ?? '' : ''
    const title = html`<span class="title-row">${GAME_BY_ID[room.gameType].title}${room.mode === 'online' ? html`<span class="room-code-sm">${room.code}</span>` : ''}${extra}</span>`
    const board = BOARDS[room.gameType]
    st.activeBoard = room.status === 'lobby' ? null : board
    const inLobby = room.status === 'lobby'
    return html`<div class="${cx('room-page', inLobby && 'lobby-page room-bg')}" style="${inLobby ? `--lobby-bg:url(/static/img/bg/${bgFor(room.gameType)}.svg)` : ''}">
      ${topBar({ back: requestLeave, menu: true, title, right: rulesButton(room.gameType), cls: inLobby ? 'topbar-glass' : room.gameType !== 'sudoku' ? 'topbar-game' : '' })}
      ${room.status === 'lobby' ? roomLobby(room) : html`<div class="board-wrap" data-key="board-${room.gameType}">${state ? board.render(state, room) : skeleton('h-96')}</div>`}
    </div>`
  },
}

const bgFor = (game) => ({ ludo: 'ludo', rummy: 'rummy', snakes: 'snakes', chess: 'chess', taboo: 'taboo' }[game] ?? 'hero')

function joinForm() {
  const s = S()
  const game = R().room?.gameType ?? st.joinGame
  return html`<div class="lobby-page room-bg" style="--lobby-bg:url(/static/img/bg/${bgFor(game)}.svg)">${topBar({ back: () => navigate('/'), cls: 'topbar-glass' })}<main class="page px-4">
    <form class="join-card card pop-in" data-submit="room.join">
      <h1 class="h1">Join room <span class="mono">${st.code}</span></h1>
      ${field('Your name', input({ value: s.displayName, maxLength: 20, placeholder: 'Enter your name', input: 'room.name', autofocus: true, aria: 'Your name' }))}
      ${btn({ type: 'submit', size: 'lg', cls: 'w-full', icon: 'log-in', label: 'Join', disabled: st.joinBusy || !s.displayName.trim() })}
      <p class="tiny muted center">If the game has already started or is full, chess rooms let you watch live.</p>
    </form></main></div>`
}

function roomLobby(room) {
  const isHost = room.hostId === room.you
  const me = room.members.find((m) => m.id === room.you)
  const seats = room.members.length + room.bots + room.localPlayers.length
  return html`<main class="safe-pad room-lobby page">
    <section class="stack-4">
      <div class="card p-5 center code-card">
        <div class="field-label">Room code</div>
        <div class="room-code" aria-label="Room code ${room.code}">${room.code.split('').map((ch, i) => html`<span style="--i:${i}">${ch}</span>`)}</div>
        <div class="row-2 center-x">
          ${btn({ variant: 'secondary', icon: st.copied ? 'check' : 'share-2', label: st.copied ? 'Link copied' : 'Invite', click: 'room.share' })}
          ${btn({ variant: 'ghost', icon: 'copy', label: 'Code', click: 'room.copyCode' })}
        </div>
        <p class="tiny muted mt-3 row-1 center-x">${raw(icon('link-2', 12))}Friends can open the link on any phone, tablet, computer or the installed app.</p>
      </div>
      <div class="card p-4">
        <div class="row-between mb-3"><h2 class="h-sec m-0">Players</h2>${badge(`${seats} / ${room.maxPlayers}`)}</div>
        <ul class="stack-2">
          ${room.members.map((m) => html`<li class="member slide-in" data-key="m-${m.id}">
            <span class="rel">${avatar(m.avatar, 38, { dim: !m.connected })}${reactionBubble({ memberId: m.id })}</span>
            <span class="flex-1 bold">${m.name}${m.id === room.you ? html`<span class="muted"> (you)</span>` : ''}</span>
            ${room.gameType === 'taboo' && m.team !== null ? badge(m.team === 0 ? 'Red' : 'Green', m.team === 0 ? 'badge-coral' : 'badge-teal') : ''}
            ${m.isHost ? html`<span class="text-warn" aria-label="Host" title="Host">${raw(icon('crown', 18))}</span>` : ''}
            ${!m.connected ? html`<span class="tiny muted">offline</span>` : m.isHost || m.ready ? html`<span class="text-good ready-pop" aria-label="Ready">${raw(icon('user-check', 18))}</span>` : html`<span class="tiny muted">not ready</span>`}
          </li>`)}
          ${Array.from({ length: room.bots }, (_, i) => html`<li class="member is-bot slide-in" data-key="bot-${i}">${avatar(i * 5 + 2, 38)}<span class="flex-1 bold">Computer ${i + 1}</span>${badge(html`${raw(icon('bot', 12))}CPU`)}</li>`)}
          ${seats < room.maxPlayers ? html`<li class="member is-empty">${raw(icon('user', 18))}<span class="small muted">Waiting for players…</span><span class="dots"><i></i><i></i><i></i></span></li>` : ''}
        </ul>
        ${room.allowsSpectators ? html`<div class="spectators mt-3"><div class="field-label row-1">${raw(icon('eye', 13))} Watching (${room.spectators.length})</div>
          ${room.spectators.length ? html`<div class="row-wrap mt-1">${room.spectators.map((m) => html`<span class="member-chip">${avatar(m.avatar, 22, { dim: !m.connected })}${m.name}${m.id === room.you ? ' (you)' : ''}</span>`)}</div>` : html`<p class="tiny muted mt-1">Anyone who opens the invite link after both seats are taken watches live.</p>`}</div>` : ''}
        ${room.gameType !== 'taboo' && room.gameType !== 'sudoku' && isHost ? html`<div class="row-2 mt-3 small">
          <span class="muted">Computer players:</span>
          ${btn({ size: 'sm', variant: 'secondary', label: '−', click: 'room.bots', v: -1, disabled: room.bots <= 0, aria: 'Fewer computer players' })}
          <span class="counter-sm">${room.bots}</span>
          ${btn({ size: 'sm', variant: 'secondary', label: '+', click: 'room.bots', v: 1, disabled: seats >= room.maxPlayers, aria: 'More computer players' })}</div>` : ''}
        ${room.gameType === 'taboo' ? html`<div class="mt-4">${field('Your team', segmented({ value: me?.team ?? -1, click: 'room.team', options: [{ value: 0, label: 'Red Team' }, { value: 1, label: 'Green Team' }, { value: -1, label: 'Auto' }] }))}</div>` : ''}
      </div>
    </section>
    <section class="card p-4 stack-4">
      <h2 class="h-sec m-0">Game settings ${!isHost ? html`<span class="small muted normal">(set by the host)</span>` : ''}</h2>
      ${gameSettingsForm({ game: room.gameType, mode: room.mode, value: room.settings, ctx: 'room', disabled: !isHost })}
      <div class="sticky-foot">
        ${room.spectating ? html`<p class="center small muted">${raw(icon('eye', 14))} You are watching this room.</p>${seats < room.maxPlayers ? btn({ size: 'lg', cls: 'w-full', label: 'Take a seat', icon: 'user-plus', click: 'room.takeSeat' }) : ''}`
          : isHost ? html`${btn({ size: 'lg', cls: cx('w-full', room.canStart && 'glow'), label: 'Start game', icon: 'play', click: 'room.start', disabled: !room.canStart })}${room.startBlocker ? html`<p class="center small muted">${room.startBlocker}</p>` : ''}`
          : btn({ size: 'lg', variant: me?.ready ? 'secondary' : 'primary', cls: 'w-full', label: me?.ready ? 'Ready ✓ — waiting for host' : "I'm ready", click: 'room.ready' })}
      </div>
    </section>
  </main>`
}

on({
  'room.home': () => navigate('/'),
  'room.name': (el) => settings.set({ displayName: el.value }),
  'room.join': async () => {
    st.joinBusy = true; invalidate()
    const ack = await socketManager.emit('join_room', { code: st.code, name: S().displayName, avatar: S().avatar })
    st.joinBusy = false
    if (!ack.ok) { toast(ack.error ?? 'Could not join', 'error'); invalidate(); return }
    applyAck(ack)
    feedback('join')
    st.needJoin = false
    invalidate()
  },
  'room.share': async () => {
    const room = R().room
    const link = `${location.origin}/room/${room.code}`
    const text = `Join my ${GAME_BY_ID[room.gameType].title} game on Game Night! Room ${room.code}`
    if (navigator.share) { try { await navigator.share({ title: 'Game Night', text, url: link }); return } catch { /* cancelled */ } }
    try { await navigator.clipboard.writeText(link) } catch { toast(link) }
    st.copied = true; invalidate()
    setTimeout(() => { st.copied = false; invalidate() }, 1500)
  },
  'room.copyCode': () => navigator.clipboard.writeText(R().room.code).then(() => toast('Code copied', 'success')).catch(() => toast(R().room.code)),
  'room.bots': (el) => roomEmit('update_settings', { bots: R().room.bots + val(el) }),
  'room.team': (el) => { const v = val(el); roomEmit('set_team', { team: v === -1 ? null : v }) },
  'room.start': () => roomEmit('start_game'),
  'room.takeSeat': () => roomEmit('take_seat'),
  'room.ready': () => { const room = R().room; const me = room.members.find((m) => m.id === room.you); feedback('click', 'select'); roomEmit('player_ready', { ready: !me?.ready }) },
})
