/** Global dialogs, toasts and banners. */
import { html, raw, on, cx } from '../core/dom.js'
import { icon } from '../icons.js'
import { btn, switchCtl, segmented, slider, field, input, avatar, skeleton, AVATAR_COUNT, val } from './ui.js'
import { ui, closeDialog } from '../state/ui.js'
import { toasts, dismissToast, toast } from '../state/toast.js'
import { settings, S, GAME_THEMES, setGameTheme, resetSettings } from '../state/settings.js'
import { session, applySession, logout } from '../state/session.js'
import { RULES } from '../content/rules.js'
import { GAMES, GAME_BY_ID } from '../content/games.js'
import { pwa, isStandalone, platform, promptInstall, applyUpdate } from '../lib/pwa.js'
import { canVibrate, feedback } from '../lib/feedback.js'
import { Api } from '../lib/api.js'
import { TABOO_CATEGORIES } from './gameParts.js'
import { R, roomEmit } from '../state/room.js'
import { connection } from '../lib/socket.js'
import { formatTime } from '../lib/utils.js'
import { navigate } from '../core/router.js'
import { invalidate } from '../core/store.js'

/** Modal frame. close = handler name used by the X, the backdrop and Escape. */
export function dialogFrame({ key, title, description, body, footer, cls, close, dismissible = true }) {
  const closing = ui.get().closing[key]
  return html`<div class="${cx('dialog-root', closing && 'is-closing')}" data-key="dlg-${key}" ${dismissible && close ? raw(`data-esc="${close}"`) : ''}>
    <div class="dialog-backdrop" ${dismissible && close ? raw(`data-click="${close}"`) : ''}></div>
    <div class="${cx('dialog', cls)}" role="dialog" aria-modal="true" aria-labelledby="dlg-title-${key}">
      <div class="dialog-head">
        <div><h2 class="dialog-title" id="dlg-title-${key}">${title}</h2>${description ? html`<p class="dialog-desc">${description}</p>` : ''}</div>
        ${dismissible && close ? btn({ variant: 'ghost', size: 'icon-sm', icon: 'x', aria: 'Close', click: close, cls: 'dialog-x' }) : ''}
      </div>
      <div class="dialog-body">${body}</div>
      ${footer ? html`<div class="dialog-foot">${footer}</div>` : ''}
    </div>
  </div>`
}

// ---- rules ----------------------------------------------------------------------------
function rulesDialog() {
  const g = ui.get().rulesFor
  if (!g) return ''
  const r = RULES[g]
  return dialogFrame({ key: 'rules', title: r.title, body: html`<div class="rules">${raw(r.body)}</div>`, cls: 'dialog-wide', close: 'dlg.rules.close',
    footer: btn({ label: 'Got it', click: 'dlg.rules.close' }) })
}

// ---- confirm --------------------------------------------------------------------------
function confirmDlg() {
  const c = ui.get().confirm
  if (!c) return ''
  return dialogFrame({ key: 'confirm', title: c.title, body: html`<div class="muted lead">${c.body}</div>`, close: 'dlg.confirm.close',
    footer: html`${btn({ variant: 'secondary', label: c.cancel ?? 'Stay', click: 'dlg.confirm.close' })}${btn({ variant: c.danger ? 'danger' : 'primary', label: c.confirm, click: 'dlg.confirm.ok' })}` })
}

// ---- install --------------------------------------------------------------------------
function installDlg() {
  if (!ui.get().installOpen) return ''
  const p = platform()
  const ev = pwa.get().installEvent
  const body = isStandalone() ? html`<p>Game Night is already installed on this device. 🎉</p>` : html`<div class="stack-4">
    ${ev ? btn({ label: 'Install now', icon: 'download', size: 'lg', cls: 'w-full', click: 'dlg.install.go' }) : ''}
    <section class="${cx('panel-2', p === 'ios' && 'is-ring')}"><h3 class="row-2 bold">${raw(icon('smartphone', 18))}iPhone & iPad (Safari)</h3>
      <ol class="olist muted"><li>Tap the <b>Share</b> button.</li><li>Choose <b>Add to Home Screen</b>.</li><li>Tap <b>Add</b>.</li></ol></section>
    <section class="${cx('panel-2', p === 'android' && 'is-ring')}"><h3 class="row-2 bold">${raw(icon('smartphone', 18))}Android (Chrome, Edge, Samsung Internet)</h3>
      <ol class="olist muted"><li>Tap <b>Install</b> above, or open the browser menu (⋮).</li><li>Choose <b>Install app</b> / <b>Add to Home screen</b>.</li></ol></section>
    <section class="${cx('panel-2', p === 'desktop' && 'is-ring')}"><h3 class="bold">Desktop (Chrome, Edge)</h3>
      <p class="muted">Click the install icon at the right end of the address bar, or menu → <b>Install Game Night</b>. Safari on macOS: File → <b>Add to Dock</b>.</p></section>
  </div>`
  return dialogFrame({ key: 'install', title: 'Install Game Night', description: 'Play full-screen from your home screen. Same rooms and friends as the website.', body, close: 'dlg.install.close' })
}

// ---- settings -------------------------------------------------------------------------
const THEMES = [
  ['system', 'System', 'linear-gradient(135deg,#f5f6fb 50%,#0f1220 50%)'], ['light', 'Light', '#f5f6fb'], ['dark', 'Dark', '#0f1220'],
]
const ACCENTS = [null, '#8b74ff', '#22d3ee', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#3b82f6']

function settingsDlg() {
  const u = ui.get()
  if (!u.settingsOpen) return ''
  const s = S()
  const nav = u.nav
  const vib = canVibrate()
  const tab = u.settingsTab
  const solo = u.gameContext?.endsWith('-solo')
  const ctx = u.gameContext?.replace('-solo', '') ?? null   // inside a game: only that game's options
  const sw = (key, label, hint, extra = {}) => switchCtl({ checked: !!s[key] && (extra.force ?? true), label, hint, click: 'set.toggle', v: key, disabled: extra.disabled })
  const navBtns = nav ? html`<div class="grid-nav">
    ${btn({ variant: 'secondary', icon: 'play', label: 'Resume', click: 'dlg.settings.close' })}
    ${nav.rules ? btn({ variant: 'secondary', icon: 'info', label: 'Rules', click: 'nav.rules' }) : ''}
    ${nav.restart ? btn({ variant: 'secondary', icon: 'rotate-ccw', label: 'Restart', click: 'nav.restart' }) : ''}
    ${nav.lobby ? btn({ variant: 'secondary', icon: 'layout-grid', label: 'Lobby', click: 'nav.lobby' }) : ''}
    ${nav.leave ? btn({ variant: 'danger', icon: 'door-open', label: 'Leave game', click: 'nav.leave' }) : btn({ variant: 'secondary', icon: 'house', label: 'Home', click: 'nav.home' })}
  </div>` : ''
  const tabs = segmented({ value: tab, click: 'set.tab', cls: 'tabs', options: [{ value: 'appearance', label: 'Look' }, { value: 'audio', label: 'Sound' }, { value: 'gameplay', label: 'Gameplay' }] })
  let body
  if (tab === 'appearance') {
    body = html`<div class="stack-4 tab-pane" data-key="tab-look">
      ${field('App theme', html`<div class="theme-grid">${THEMES.map(([id, label, swc]) => html`<button class="${cx('theme-opt', s.theme === id && 'is-on')}" data-click="set.theme" data-v="${JSON.stringify(id)}"><span class="swatch" style="background:${swc}"></span>${label}</button>`)}</div>`)}
      ${GAMES.filter((g) => g.id === ctx).filter((g) => GAME_THEMES[g.id]).map((g) => field(`${g.title} theme`, segmented({ value: `${g.id}|${s.gameThemes[g.id]}`, click: 'set.gameTheme', options: GAME_THEMES[g.id].map((t) => ({ value: `${g.id}|${t}`, label: t })) })))}
      ${ctx === 'ludo' ? field('Ludo token style', raw(pickSeg('tokenStyle', s.tokenStyle, [['classic', 'Pin'], ['gem', 'Gem'], ['flat', 'Flat']]))) : ''}
      ${field('Animations', raw(pickSeg('animation', s.animation, [['full', 'Full'], ['reduced', 'Reduced'], ['off', 'Off']])))}
    </div>`
  } else if (tab === 'audio') {
    body = html`<div class="divide tab-pane" data-key="tab-audio">
      ${sw('sound', 'Sound', 'Master switch')}
      ${sw('sfx', 'Sound effects', null, { disabled: !s.sound })}
      ${sw('turnSound', 'Your-turn sound', null, { disabled: !s.sound })}
      ${slider({ value: s.volume, input: 'set.volume', label: 'Volume' })}
      ${switchCtl({ checked: s.vibration && vib, label: html`<span class="row-2">${raw(icon('vibrate', 16))}Vibration</span>`, hint: vib ? 'Subtle haptics for turns, dice and captures' : 'Not supported by this browser (e.g. iPhone Safari)', click: 'set.toggle', v: 'vibration', disabled: !vib })}
      <p class="tiny muted pt-3">Background music is not included: game sounds only.</p>
    </div>`
  } else {
    const sudoku = ctx === 'sudoku'
    const multi = !solo
    const hintLabel = { ludo: ['Highlight movable tokens', 'Glow on the tokens you can move'], chess: ['Show legal moves', 'Dots on the squares a piece can move to'], sudoku: ['Show hints', 'Hint button in Sudoku'] }[ctx] ?? ['Show hints', 'Sudoku hint button, Ludo move highlights, Chess legal moves']
    body = html`<div class="divide tab-pane" data-key="tab-game">
      ${ctx === 'taboo' ? html`<div class="py-2">${field('Word categories', html`<select class="input" data-change="set.tabooCat" aria-label="Word categories">${TABOO_CATEGORIES.map(([id, label]) => html`<option value="${id}" ${(s.tabooCategory ?? 'all') === id ? raw('selected') : ''}>${id === 'all' ? 'All categories (mixed)' : label}</option>`)}</select>`)}
        <p class="tiny muted mt-1">Used for Quick Words, Party Mode and the rooms you host. New words start from the next card or game.</p></div>` : ''}
      ${['ludo', 'chess', 'sudoku'].includes(ctx) ? sw('showHints', hintLabel[0], hintLabel[1]) : ''}
      ${sudoku ? html`${sw('mistakeHighlight', 'Mistake highlighting', 'Sudoku: mark wrong numbers in red')}
      ${sw('sudokuAutoNotes', 'Auto-remove notes', 'Sudoku: placing a number clears it from related notes')}
      ${sw('sudokuDimCompleted', 'Dim completed numbers', 'Sudoku number pad')}
      <div class="py-2">${field('Solo Sudoku hint limit', raw(pickSeg('sudokuHintLimit', s.sudokuHintLimit, [[0, '0'], [1, '1'], [3, '3'], [5, '5'], [99, '∞']])))}</div>` : ''}
      ${ctx === 'chess' ? html`${sw('chessCoords', 'Board coordinates', 'Chess: show a–h and 1–8 on the board')}
      ${sw('chessFlip', 'Flip board each turn', 'Chess pass & play: the board turns to face the player to move')}` : ''}
      ${multi ? html`${sw('reactions', 'Reactions', 'Show emoji reactions from other players')}
      ${sw('turnNotifications', 'Turn notifications', "Banner + sound when it's your turn")}` : ''}
      <div class="pt-3">${btn({ variant: 'ghost', size: 'sm', label: 'Reset all settings', click: 'set.reset' })}</div>
    </div>`
  }
  const ctxTitle = ctx ? GAME_BY_ID[ctx]?.title : null
  return dialogFrame({ key: 'settings', title: ctxTitle ? `${ctxTitle} settings` : 'Settings', description: nav ? 'Online games keep running while this is open.' : ctx ? `Options for ${ctxTitle} only.` : 'App-wide options. Each game shows its own options when you open settings inside it.',
    body: html`${navBtns}${tabs}${body}`, close: 'dlg.settings.close' })
}

/** Segmented control that writes settings[key] = value. */
function pickSeg(key, value, opts) {
  return segmented({ value: JSON.stringify([key, value]), click: 'set.pick', options: opts.map(([v, l]) => ({ value: JSON.stringify([key, v]), label: l })) }).s
}

// ---- profile --------------------------------------------------------------------------
const prof = { stats: null, loading: false, mode: 'register', username: '', password: '', busy: false }

function profileDlg() {
  if (!ui.get().profileOpen) return ''
  const s = S()
  const user = session.get().user
  const account = user && !user.isGuest ? html`<div class="row-between"><div class="small">Signed in as <b>${user.username}</b>. Your name, avatar and settings follow you to any device.</div>${btn({ variant: 'ghost', size: 'sm', icon: 'log-out', label: 'Sign out', click: 'prof.logout' })}</div>`
    : html`<div class="stack-3"><div class="small muted">You are playing as a guest, and that's fine: anyone can join a game or a room code with just a name. An account (username + password) is optional and keeps your name, avatar and settings on every device.</div>
      ${segmented({ value: prof.mode, click: 'prof.mode', options: [{ value: 'register', label: 'Create account' }, { value: 'login', label: 'Sign in' }] })}
      <form class="stack-2" data-submit="prof.submit">
        ${input({ autocomplete: 'username', placeholder: 'Username', value: prof.username, input: 'prof.user', aria: 'Username' })}
        ${input({ type: 'password', autocomplete: prof.mode === 'register' ? 'new-password' : 'current-password', placeholder: 'Password (8+ characters)', value: prof.password, input: 'prof.pass', aria: 'Password' })}
        ${btn({ type: 'submit', label: prof.mode === 'register' ? 'Create account' : 'Sign in', cls: 'w-full', disabled: prof.busy || !prof.username || prof.password.length < 8 })}
      </form></div>`
  const body = html`<div class="stack-5">
    <div class="row-3">${avatar(s.avatar, 56, { cls: 'pop-in' })}<div class="flex-1">${field('Display name', input({ value: s.displayName, maxLength: 20, placeholder: 'Your name', input: 'prof.name', aria: 'Display name' }))}</div></div>
    ${field('Choose your avatar', html`<div class="avatar-grid">${[12, 13, 14, 15, 16, ...Array.from({ length: 12 }, (_, i) => i)].map((i) => html`<button class="${cx('avatar-opt', s.avatar === i && 'is-on')}" aria-label="Avatar ${i + 1}" aria-pressed="${String(s.avatar === i)}" data-click="prof.avatar" data-v="${i}">${avatar(i, 44)}</button>`)}</div>`)}
    <p class="tiny muted">Your avatar shows in every game and room.</p>
    <section class="panel-outline">${account}</section>
  </div>`
  return dialogFrame({ key: 'profile', title: 'Your profile', body, cls: 'dialog-mid', close: 'dlg.profile.close' })
}

let nameTimer
on({
  'prof.name': (el) => {
    settings.set({ displayName: el.value })
    clearTimeout(nameTimer)
    nameTimer = setTimeout(() => { if (session.get().user) Api.updateMe({ displayName: el.value }).catch(() => undefined) }, 800)
  },
  'prof.avatar': (el) => {
    const a = val(el)
    settings.set({ avatar: a })
    feedback('click', 'select')
    if (session.get().user) Api.updateMe({ avatar: a }).catch(() => undefined)
  },
  'prof.mode': (el) => { prof.mode = val(el); invalidate() },
  'prof.user': (el) => { prof.username = el.value; invalidate() },
  'prof.pass': (el) => { prof.password = el.value; invalidate() },
  'prof.submit': async () => {
    prof.busy = true; invalidate()
    try {
      const body = { username: prof.username, password: prof.password }
      const r = prof.mode === 'register' ? await Api.register({ ...body, displayName: S().displayName || undefined }) : await Api.login(body)
      applySession(r)
      toast(prof.mode === 'register' ? 'Account created. Your progress now syncs.' : `Welcome back, ${r.user.displayName}!`, 'success')
      prof.username = ''; prof.password = ''; prof.stats = null
    } catch (e) {
      toast(e.message, 'error')
    } finally {
      prof.busy = false; invalidate()
    }
  },
  'prof.logout': async () => { await logout(); prof.stats = null; invalidate() },
  'dlg.profile.close': () => closeDialog('profile', { profileOpen: false }),
  'dlg.rules.close': () => closeDialog('rules', { rulesFor: null }),
  'dlg.install.close': () => closeDialog('install', { installOpen: false }),
  'dlg.install.go': () => promptInstall().then(() => closeDialog('install', { installOpen: false })),
  'dlg.confirm.close': () => closeDialog('confirm', { confirm: null }),
  'dlg.confirm.ok': () => { const c = ui.get().confirm; closeDialog('confirm', { confirm: null }); c?.onConfirm?.() },
  'dlg.settings.close': () => closeDialog('settings', { settingsOpen: false }),
  'set.tab': (el) => ui.set({ settingsTab: val(el) }),
  'set.tabooCat': (el) => {
    settings.set({ tabooCategory: el.value })
    const room = R().room
    if (room?.gameType === 'taboo' && room.status === 'lobby' && room.hostId === room.you) roomEmit('update_settings', { settings: { ...room.settings, category: el.value } })
  },
  'set.toggle': (el) => { const k = val(el); settings.set({ [k]: !S()[k] }); if (k === 'sfx' && S().sfx) feedback('click') },
  'set.theme': (el) => settings.set({ theme: val(el) }),
  'set.accent': (el) => settings.set({ accent: val(el) }),
  'set.accentCustom': (el) => settings.set({ accent: el.value }),
  'set.bg': (el) => settings.set({ backgroundColor: el.value }),
  'set.bgReset': () => settings.set({ backgroundColor: null }),
  'set.board': (el) => settings.set({ boardColor: el.value }),
  'set.boardReset': () => settings.set({ boardColor: null }),
  'set.volume': (el) => settings.set({ volume: Number(el.value) }),
  'set.pick': (el) => { const [k, v] = JSON.parse(val(el)); settings.set({ [k]: v }) },
  'set.gameTheme': (el) => { const [g, ...t] = val(el).split('|'); setGameTheme(g, t.join('|')) },
  'set.reset': () => { resetSettings(); toast('Settings reset') },
  'nav.rules': () => { const n = ui.get().nav; ui.set({ settingsOpen: false, rulesFor: n?.rules ?? null }) },
  'nav.restart': () => { const n = ui.get().nav; closeDialog('settings', { settingsOpen: false }); n?.restart?.() },
  'nav.lobby': () => { const n = ui.get().nav; closeDialog('settings', { settingsOpen: false }); n?.lobby?.() },
  'nav.leave': () => { const n = ui.get().nav; closeDialog('settings', { settingsOpen: false }); n?.leave?.() },
  'nav.home': () => { closeDialog('settings', { settingsOpen: false }); navigate('/') },
  'toast.dismiss': (el) => dismissToast(val(el)),
  'pwa.update': () => applyUpdate(),
})

// ---- toasts & banners -----------------------------------------------------------------
function toaster() {
  const ic = { error: icon('circle-x', 18, 'text-bad'), success: icon('circle-check', 18, 'text-good'), info: icon('info', 18, 'text-accent') }
  return html`<div class="toaster" aria-live="polite">${toasts.get().items.map((t) => html`<button class="${cx('toast', `toast-${t.tone}`, t.leaving && 'is-leaving')}" data-key="toast-${t.id}" data-click="toast.dismiss" data-v="${t.id}">${raw(ic[t.tone])}${t.message}</button>`)}</div>`
}

function updateBanner() {
  if (!pwa.get().needRefresh) return ''
  return html`<div class="update-banner" role="alert">${raw(icon('refresh-cw', 20, 'text-accent'))}<div class="flex-1 small"><b>A new version is ready.</b><br><span class="muted">Reload to update (your games are kept).</span></div>${btn({ size: 'sm', label: 'Reload', click: 'pwa.update' })}</div>`
}

// ---- connection lost / reconnecting ----
const net = { was: false, lostAt: 0 }
connection.subscribe((c) => {
  if (c.status === 'connected' && c.online !== false) {
    if (net.lostAt && Date.now() - net.lostAt > 1500) toast('Reconnected. You are back in the game.', 'success')
    net.was = true; net.lostAt = 0
  } else if (net.was && !net.lostAt) net.lostAt = Date.now()
})
function reconnectBanner() {
  const c = connection.get()
  if (!net.lostAt || (c.status === 'connected' && c.online !== false) || Date.now() - net.lostAt < 1200) {
    if (net.lostAt) setTimeout(invalidate, 1300)
    return ''
  }
  const inRoom = !!R().code
  return html`<div class="reconnect-banner" role="alert" aria-live="assertive">
    <span class="rc-spin" aria-hidden="true"></span>
    <div><b>${c.online === false ? 'You are offline' : 'Reconnecting…'}</b><span>${inRoom ? 'Your seat is kept. The game continues as soon as you are back.' : 'Trying to reach the game server.'}</span></div>
  </div>`
}

export function globalOverlays() {
  return html`${settingsDlg()}${rulesDialog()}${installDlg()}${profileDlg()}${confirmDlg()}${toaster()}${updateBanner()}${reconnectBanner()}`
}

export function onProfileClosed() { prof.stats = null }
