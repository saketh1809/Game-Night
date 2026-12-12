/** Taboo word deck (the same original word list the server uses). */
import { shuffle } from '../lib/utils.js'

let data = null
let loading = null
export function loadWords() {
  loading ??= fetch('/data/taboo_words.json').then((r) => { if (!r.ok) throw new Error('Word list unavailable'); return r.json() })
    .then((d) => { data = d; return d }).catch((e) => { loading = null; throw e })
  return loading
}
export const wordsReady = () => !!data

export function categories() {
  return [{ id: 'all', name: 'All categories' }, ...(data?.categories ?? []).map((c) => ({ id: c.id, name: c.name }))]
}

export function pool(category) {
  return (data?.categories ?? []).filter((c) => category === 'all' || c.id === category).flatMap((c) => c.words.map((w) => ({ ...w, category: c.id })))
}

/** Deals each word once (shuffled) before any word repeats. */
export class Deck {
  constructor(category) { this.category = category; this.dealt = 0; this.refill() }
  refill() { this.cards = shuffle(pool(this.category)) }
  get remaining() { return this.cards.length }
  get size() { return pool(this.category).length }
  next() {
    if (!this.cards.length) this.refill()
    this.dealt++
    return this.cards.pop()
  }
}

export const TABOO_THEMES = {
  'Party Neon': { bg: 'url(/static/img/bg/taboo.svg) center/cover fixed, #7b1fa2', card: '#e11d2e', ink: '#ffffff', accent: '#ffb300', taboo: '#ffffff', listInk: '#111827', headInk: '#ffffff' },
  Minimal: { bg: 'var(--bg)', card: 'var(--accent)', ink: 'var(--fg)', accent: 'var(--accent)', taboo: 'var(--surface)', listInk: 'var(--fg)', headInk: 'var(--accent-fg)' },
  Retro: { bg: '#f4e4c1', card: '#e4572e', ink: '#29335c', accent: '#17bebb', taboo: '#29335c', listInk: '#fffaf0', headInk: '#fffaf0' },
  Pastel: { bg: '#fdf2f8', card: '#c4b5fd', ink: '#1e1b4b', accent: '#f472b6', taboo: '#ffffff', listInk: '#1e1b4b', headInk: '#1e1b4b' },
  'Dark Party': { bg: '#09090b', card: '#facc15', ink: '#fafafa', accent: '#facc15', taboo: '#18181b', listInk: '#fafafa', headInk: '#111111' },
}

export const tabooVars = (t) => `--tb-bg:${t.bg};--tb-card:${t.card};--tb-ink:${t.ink};--tb-accent:${t.accent};--tb-taboo:${t.taboo};--tb-list-ink:${t.listInk ?? '#111827'};--tb-head-ink:${t.headInk ?? '#fff'}`
