/** Shared view helpers (buttons, switches, segmented controls, avatars…). Each returns HTML. */
import { html, raw, cx, esc } from '../core/dom.js'
import { icon } from '../icons.js'

/** Encode a value for data-v (read back with val(el)). */
export const dv = (v) => esc(JSON.stringify(v))
export const val = (el) => JSON.parse(el.dataset.v ?? 'null')

/**
 * btn({ label, icon, variant: primary|secondary|outline|ghost|danger|good, size: sm|md|lg|icon|icon-sm,
 *       click, v, disabled, cls, title, aria, type, attrs })
 */
export function btn(o) {
  const content = html`${o.icon ? raw(icon(o.icon, o.iconSize ?? (o.size === 'sm' ? 16 : o.size === 'lg' ? 20 : 18))) : ''}${o.label !== undefined ? (o.labelCls ? html`<span class="${o.labelCls}">${o.label}</span>` : o.label) : ''}`
  return html`<button type="${o.type ?? 'button'}" class="${cx('btn', `btn-${o.variant ?? 'primary'}`, `btn-${o.size ?? 'md'}`, o.cls)}"
    ${o.click ? raw(`data-click="${esc(o.click)}"`) : ''} ${o.v !== undefined ? raw(`data-v="${dv(o.v)}"`) : ''}
    ${o.disabled ? raw('disabled') : ''} ${o.title ? raw(`title="${esc(o.title)}"`) : ''} ${o.aria ? raw(`aria-label="${esc(o.aria)}"`) : ''}
    ${o.key ? raw(`data-key="${esc(o.key)}"`) : ''} ${raw(o.attrs ?? '')}>${content}</button>`
}

export function switchCtl({ checked, click, label, hint, disabled, v }) {
  return html`<label class="${cx('switch-row', disabled && 'is-disabled')}">
    <span><span class="switch-label">${label}</span>${hint ? html`<span class="switch-hint">${hint}</span>` : ''}</span>
    <button type="button" role="switch" aria-checked="${checked ? 'true' : 'false'}" class="switch" data-click="${click}"
      ${v !== undefined ? raw(`data-v="${dv(v)}"`) : ''} ${disabled ? raw('disabled') : ''} aria-label="${typeof label === 'string' ? label : 'Toggle'}"><span class="switch-thumb"></span></button>
  </label>`
}

/** options: [{ value, label }] — click handler receives el with data-v = value. */
export function segmented({ value, options, click, cls, name }) {
  return html`<div role="radiogroup" class="${cx('seg', cls)}" ${name ? raw(`aria-label="${esc(name)}"`) : ''}>
    ${options.map((o) => html`<button type="button" role="radio" aria-checked="${o.value === value ? 'true' : 'false'}" class="${cx('seg-opt', o.value === value && 'is-on')}" data-click="${click}" data-v="${JSON.stringify(o.value)}">${o.label}</button>`)}
  </div>`
}

export function slider({ value, input, label, min = 0, max = 1, step = 0.05 }) {
  const pct = Math.round(((value - min) / (max - min)) * 100)
  return html`<div class="slider-row">
    <div class="slider-head"><span>${label}</span><span class="muted">${pct}%</span></div>
    <input type="range" class="range" min="${min}" max="${max}" step="${step}" value="${value}" data-input="${input}" aria-label="${label}" style="--pct:${pct}%">
  </div>`
}

export const field = (label, body, cls = '') => html`<div class="${cx('field', cls)}"><div class="field-label">${label}</div>${body}</div>`
export const badge = (body, cls = '') => html`<span class="${cx('badge', cls)}">${body}</span>`
export const skeleton = (cls = '') => html`<div class="${cx('skeleton', cls)}"></div>`

export function input(o) {
  return html`<input class="${cx('input', o.cls)}" ${raw(Object.entries({
    type: o.type ?? 'text', value: o.value ?? '', placeholder: o.placeholder, maxlength: o.maxLength,
    'aria-label': o.aria, autocomplete: o.autocomplete, name: o.name, id: o.id,
    'data-input': o.input, 'data-key': o.key, inputmode: o.inputmode,
  }).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => `${k}="${esc(v)}"`).join(' '))} ${o.disabled ? raw('disabled') : ''} ${o.autofocus ? raw('autofocus') : ''}>`
}

// ---- avatars ------------------------------------------------------------------------
const AV_ICONS = ['cat', 'dog', 'bird', 'fish', 'rabbit', 'squirrel', 'turtle', 'ghost', 'rocket', 'star', 'crown', 'flame']
const AV_COLORS = ['#f97316', '#0ea5e9', '#22c55e', '#a855f7', '#ef4444', '#14b8a6', '#eab308', '#6366f1', '#ec4899', '#84cc16', '#f43f5e', '#06b6d4']
/** 0-11: icon avatars; 12-16: illustrated portraits. */
export const PORTRAITS = 5
export const AVATAR_COUNT = AV_ICONS.length + PORTRAITS

export function avatar(index, size = 40, { ring, dim, cls } = {}) {
  const n = ((Number(index) || 0) % AVATAR_COUNT + AVATAR_COUNT) % AVATAR_COUNT
  if (n >= AV_ICONS.length) {
    return html`<span class="${cx('avatar avatar-photo', ring && 'turn-ring is-ring', dim && 'is-dim', cls)}" aria-hidden="true" style="width:${size}px;height:${size}px"><img src="/static/img/rummy/av-${n - AV_ICONS.length + 1}.webp" alt="" draggable="false"></span>`
  }
  const i = n
  const c = AV_COLORS[i]
  return html`<span class="${cx('avatar', ring && 'turn-ring is-ring', dim && 'is-dim', cls)}" aria-hidden="true"
    style="width:${size}px;height:${size}px;background:radial-gradient(circle at 30% 25%, color-mix(in srgb, ${c} 70%, white), ${c})">${raw(icon(AV_ICONS[i], Math.round(size * 0.55)))}</span>`
}
