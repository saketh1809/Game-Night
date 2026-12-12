/** Shared Taboo screen parts: round title, team score panels with the timer,
 *  the red-header word card, Wrong / Pass / Correct buttons and the team bar. */
import { html, raw, cx } from '../core/dom.js'
import { icon } from '../icons.js'
import { on } from '../core/dom.js'
import { btn } from '../components/ui.js'
import { settings, S } from '../state/settings.js'

export const TEAM_COLORS = ['#e11d2e', '#16a34a']
export const TEAM_SOFT = ['#ffd5d9', '#d1fadf']

export function roundTitle(round, rounds) {
  return html`<h2 class="tb-round" data-key="rt-${round}">${round}. Round${rounds ? html`<span class="tb-round-of"> of ${rounds}</span>` : ''}</h2>`
}

/** teams: [{ name, score, sub }], active: team index or null, left/total: seconds (null = no timer). */
export function scorePanel({ teams, active, left, total, label }) {
  const pct = left !== null && total ? Math.max(0, Math.min(1, left / total)) : 1
  const urgent = left !== null && left <= 5
  const team = (t, i) => html`<div class="${cx('tb-team', i === active && 'is-active')}" style="--tc:${TEAM_COLORS[i]}" data-key="tbt-${i}">
    <div class="tb-team-top"><span class="tb-team-score" data-key="tbs-${i}-${t.score}">${t.score}</span></div>
    <div class="tb-team-bot" title="${t.subTitle ?? ''}">${t.sub ?? ''}</div>
    <span class="tb-team-name">${t.name}</span>
  </div>`
  return html`<div class="tb-panel">
    ${team(teams[0], 0)}
    <div class="${cx('tb-timer', urgent && 'is-urgent', left === null && 'is-idle')}" role="timer" style="--p:${pct}">
      <span class="tb-timer-ic">${raw(icon(left === null ? 'hourglass' : 'clock', 22))}</span>
      <span class="tb-timer-num" data-key="tbn-${urgent ? left : 'x'}">${left === null ? (label ?? '—') : left}</span>
    </div>
    ${team(teams[1], 1)}
  </div>`
}

export function tabooCard({ word, taboo, category, flash, key, hideTaboo, tip, struck }) {
  return html`<div class="${cx('tb-card flip-in', flash && `flash-${flash}`)}" data-key="${key}">
    <div class="tb-card-head">${category ? html`<span class="tb-card-cat">${category}</span>` : ''}<span class="tb-card-word">${word}</span></div>
    <ul class="${cx('tb-card-list', struck && 'is-struck')}">${hideTaboo
      ? html`<li class="tb-card-tip">${tip ?? ''}</li>`
      : taboo.map((t, i) => html`<li style="--i:${i}">${t}</li>`)}</ul>
  </div>`
}

/** handlers: { wrong, pass, correct } click names (null hides the button), v: values, disabled flags. */
export function actionRow({ wrong, pass, correct, passDisabled, labels = {} }) {
  const b = (cls, click, label, ic, disabled) => click ? html`<button type="button" class="${cx('tb-btn', cls)}" data-click="${click.name}" data-v="${JSON.stringify(click.v)}" ${disabled ? raw('disabled') : ''}>${raw(icon(ic, 20))}<span>${label}</span></button>` : ''
  return html`<div class="tb-actions">
    ${b('is-wrong', wrong, labels.wrong ?? 'Wrong', 'ban')}
    ${b('is-pass', pass, labels.pass ?? 'Pass', 'skip-forward', passDisabled)}
    ${b('is-correct', correct, labels.correct ?? 'Correct', 'check')}
  </div>`
}

/** Sound on/off button for the Taboo top bar. */
export function volumeButton(on) {
  return btn({ variant: 'ghost', size: 'icon-sm', icon: on ? 'volume-2' : 'volume-x', iconSize: 20, aria: on ? 'Mute sound' : 'Turn sound on', click: 'tb.volume' })
}

export function teamBar(name, i, extra = '') {
  return html`<div class="tb-teambar" style="--tc:${TEAM_COLORS[i]}" data-key="tbb-${i}"><span>${name}</span>${extra}</div>`
}

on({ 'tb.volume': () => settings.set({ sound: !S().sound }) })
