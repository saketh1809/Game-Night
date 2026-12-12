/** Original vector artwork for each game card. */
export function gameArt(game, cls = '') {
  const svg = (label, body) => `<svg viewBox="0 0 200 120" class="art ${cls}" role="img" aria-label="${label}" preserveAspectRatio="xMidYMid slice">${body}</svg>`
  switch (game) {
    case 'rummy':
      return svg('Fanned playing cards', `<rect width="200" height="120" fill="#0f5132"/><ellipse cx="100" cy="135" rx="120" ry="70" fill="#14653f"/>
        ${[-24, -8, 8, 24].map((r, i) => `<g class="art-card" style="--r:${r}deg;--i:${i}" transform="rotate(${r} 100 120)"><rect x="78" y="22" width="44" height="64" rx="6" fill="#fff" stroke="#d1d5db"/>
        <text x="85" y="40" font-size="13" font-weight="700" fill="${i % 2 ? '#111827' : '#dc2626'}">${['A', 'K', 'Q', '★'][i]}</text>
        <text x="100" y="66" font-size="20" text-anchor="middle" fill="${i % 2 ? '#111827' : '#dc2626'}">${['♥', '♠', '♦', '♣'][i]}</text></g>`).join('')}`)
    case 'sudoku':
      return svg('Sudoku grid', `<rect width="200" height="120" fill="#eef2ff"/><g transform="translate(55 6)">
        <rect width="90" height="108" rx="8" fill="#fff" stroke="#6366f1" stroke-width="2"/>
        ${[1, 2].map((k) => `<line x1="${k * 30}" y1="0" x2="${k * 30}" y2="108" stroke="#6366f1" stroke-width="1.5"/><line x1="0" y1="${k * 36}" x2="90" y2="${k * 36}" stroke="#6366f1" stroke-width="1.5"/>`).join('')}
        ${[['5', 15, 24], ['3', 45, 60], ['9', 75, 24], ['7', 15, 96], ['1', 75, 96], ['8', 45, 24]].map(([d, x, y], i) => `<text class="art-num" style="--i:${i}" x="${x}" y="${y}" font-size="20" font-weight="700" text-anchor="middle" fill="${d === '3' ? '#6366f1' : '#1e1b4b'}">${d}</text>`).join('')}
        <rect class="art-sel" x="31" y="37" width="28" height="34" rx="4" fill="#6366f1" opacity=".12"/></g>`)
    case 'ludo':
      return svg('Ludo board and die', `<rect width="200" height="120" fill="#fff7ed"/><g transform="translate(40 4)">
        <rect width="112" height="112" rx="10" fill="#fff" stroke="#fdba74" stroke-width="2"/>
        <rect x="4" y="4" width="44" height="44" rx="8" fill="#ef4444"/><rect x="64" y="4" width="44" height="44" rx="8" fill="#22c55e"/>
        <rect x="4" y="64" width="44" height="44" rx="8" fill="#3b82f6"/><rect x="64" y="64" width="44" height="44" rx="8" fill="#eab308"/>
        <polygon points="56,40 72,56 56,72 40,56" fill="#f59e0b"/>
        ${[[26, 26], [86, 26], [26, 86], [86, 86]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="9" fill="#fff"/>`).join('')}</g>
        <g class="art-die" transform="translate(150 70) rotate(14)"><rect width="36" height="36" rx="8" fill="#fff" stroke="#111827" stroke-width="2"/>
        ${[[10, 10], [26, 26], [18, 18]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.2" fill="#111827"/>`).join('')}</g>`)
    case 'snakes':
      return svg('Snakes and ladders board', `<rect width="200" height="120" fill="#fef3c7"/>
        ${Array.from({ length: 30 }, (_, i) => `<rect x="${(i % 10) * 20}" y="${Math.floor(i / 10) * 40}" width="20" height="40" fill="${(i + Math.floor(i / 10)) % 2 ? '#fde68a' : '#fcd34d'}" opacity=".6"/>`).join('')}
        <g stroke="#92400e" stroke-width="4" stroke-linecap="round"><line x1="30" y1="110" x2="70" y2="12"/><line x1="48" y1="110" x2="88" y2="12"/>
        ${[0, 1, 2, 3, 4].map((k) => `<line x1="${34 + k * 8}" y1="${100 - k * 20}" x2="${52 + k * 8}" y2="${100 - k * 20}" stroke-width="3"/>`).join('')}</g>
        <path class="art-snake" d="M150 14 C 110 30, 190 50, 140 70 S 130 100, 170 110" stroke="#16a34a" stroke-width="9" fill="none" stroke-linecap="round"/>
        <circle cx="150" cy="14" r="8" fill="#15803d"/><circle cx="147" cy="12" r="1.6" fill="#fff"/>`)
    case 'taboo':
      return svg('Word card', `<rect width="200" height="120" fill="#fdf2f8"/><g class="art-taboo" transform="rotate(-6 100 60)">
        <rect x="58" y="10" width="84" height="100" rx="10" fill="#ec4899"/><rect x="64" y="16" width="72" height="26" rx="6" fill="#fff"/>
        <text x="100" y="34" font-size="13" font-weight="800" text-anchor="middle" fill="#9d174d">VOLCANO</text>
        ${['lava', 'eruption', 'magma'].map((w, i) => `<text x="100" y="${60 + i * 15}" font-size="10" text-anchor="middle" fill="#fff" text-decoration="line-through">${w}</text>`).join('')}</g>`)
    case 'chess':
      return svg('Chess board with king and knight', `<rect width="200" height="120" fill="#3a2314"/>
        <g transform="translate(40 -10) skewX(-12)">${Array.from({ length: 36 }, (_, i) => `<rect x="${(i % 6) * 22}" y="${Math.floor(i / 6) * 22}" width="22" height="22" fill="${(i + Math.floor(i / 6)) % 2 ? '#b58863' : '#f0d9b5'}"/>`).join('')}</g>
        <g class="art-king" transform="translate(70 18)"><path d="M18 4v10M13 9h10" stroke="#111" stroke-width="3"/><path d="M8 72h20l-3-14c6-6 8-16 2-24-3-4-6-5-9-5s-6 1-9 5c-6 8-4 18 2 24z" fill="#111"/><rect x="2" y="72" width="32" height="8" rx="3" fill="#111"/></g>
        <g class="art-knight" transform="translate(116 30)"><path d="M6 66h30l-2-12c4-10 4-24-6-34-4-4-10-6-16-6l2 8-10 12 4 6 8-4c2 6-4 12-8 18z" fill="#fff" stroke="#111" stroke-width="2.5"/><rect x="2" y="66" width="38" height="8" rx="3" fill="#fff" stroke="#111" stroke-width="2.5"/><circle cx="14" cy="22" r="2" fill="#111"/></g>`)
  }
  return ''
}
