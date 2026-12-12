/**
 * Pure hand-arrangement helpers. Every function returns a layout that is a
 * one-to-one permutation of the hand: cards are never duplicated or lost.
 * Layout = { groups: string[][], loose: string[] }
 */
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']
const SUIT_ORDER = { H: 0, S: 1, D: 2, C: 3, JOKER: 4 }

export function fromServer(hand, groups) {
  const ids = new Set(hand.map((c) => c.id))
  const used = new Set()
  const clean = []
  for (const g of groups) {
    const keep = []
    for (const id of g) if (ids.has(id) && !used.has(id)) { used.add(id); keep.push(id) }
    if (keep.length) clean.push(keep)
  }
  return { groups: clean, loose: hand.map((c) => c.id).filter((id) => !used.has(id)) }
}

export const flatten = (l) => [...l.groups.flat(), ...l.loose]

export function isPermutation(l, hand) {
  const f = flatten(l)
  return f.length === hand.length && new Set(f).size === f.length && hand.every((c) => f.includes(c.id))
}

function without(l, ids) {
  return { groups: l.groups.map((g) => g.filter((x) => !ids.has(x))).filter((g) => g.length > 0), loose: l.loose.filter((x) => !ids.has(x)) }
}

/** Move `ids` to group `target` (-1 = loose, 'new' = a new group) before index `at`. */
export function move(l, ids, target, at) {
  const set = new Set(ids)
  const targetGroup = typeof target === 'number' && target >= 0 ? l.groups[target] : null
  const anchor = targetGroup && at !== undefined ? targetGroup.slice(at).find((x) => !set.has(x)) : undefined
  const anchorLoose = target === -1 && at !== undefined ? l.loose.slice(at).find((x) => !set.has(x)) : undefined
  const base = without(l, set)
  if (target === 'new') return { groups: [...base.groups, [...ids]], loose: base.loose }
  if (target === -1) {
    const i = anchorLoose ? base.loose.indexOf(anchorLoose) : base.loose.length
    const loose = [...base.loose]
    loose.splice(i < 0 ? loose.length : i, 0, ...ids)
    return { groups: base.groups, loose }
  }
  const survivor = targetGroup?.find((x) => !set.has(x))
  const gi = survivor ? base.groups.findIndex((g) => g.includes(survivor)) : -1
  if (gi < 0) return { groups: [...base.groups, [...ids]], loose: base.loose }
  const g = [...base.groups[gi]]
  const i = anchor ? g.indexOf(anchor) : g.length
  g.splice(i < 0 ? g.length : i, 0, ...ids)
  const groups = [...base.groups]
  groups[gi] = g
  return { groups, loose: base.loose }
}

export const ungroup = (l, ids) => move(l, ids, -1)

export function dissolve(l, gi) {
  const g = l.groups[gi]
  return g ? { groups: l.groups.filter((_, i) => i !== gi), loose: [...l.loose, ...g] } : l
}

const rankIdx = (c) => RANKS.indexOf(c.rank)

/** Sort: groups you made stay exactly as they are; loose cards are ordered by suit, then rank (jokers last). */
export function sortBySuit(hand, layout) {
  const byId = Object.fromEntries(hand.map((c) => [c.id, c]))
  const base = layout ?? { groups: [], loose: hand.map((c) => c.id) }
  const key = (c) => {
    const joker = c.isPrintedJoker || c.isWildJoker
    return [joker ? 9 : SUIT_ORDER[c.suit] ?? 8, joker ? (c.isPrintedJoker ? 99 : rankIdx(c)) : rankIdx(c)]
  }
  const loose = [...base.loose].sort((a, b) => {
    const ka = key(byId[a]), kb = key(byId[b])
    return ka[0] - kb[0] || ka[1] - kb[1]
  })
  return { groups: base.groups.map((g) => [...g]), loose }
}

/** Server keeps groups of 2+ cards; singletons travel as loose cards. */
export function toServer(l) {
  const groups = l.groups.filter((g) => g.length >= 2)
  const singles = l.groups.filter((g) => g.length < 2).flat()
  return { orderedIds: [...groups.flat(), ...singles, ...l.loose], groups }
}
