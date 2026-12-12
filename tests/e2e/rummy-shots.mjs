import { chromium, devices } from 'playwright'
const b = await chromium.launch({ args: ['--no-sandbox'] })
const errs = []
const sets = { d: { viewport: { width: 1440, height: 860 } }, s: { viewport: { width: 1280, height: 680 } }, m: { ...devices['Pixel 7'] }, l: { ...devices['Pixel 7 landscape'] } }
const which = (process.argv[2] || 'd,s,m,l').split(',')
const bots = Number(process.argv[3] || 3)
for (const label of which) {
  const ctx = await b.newContext(sets[label])
  await ctx.addInitScript(() => localStorage.setItem('gn-settings', JSON.stringify({ state: { displayName: 'saketh', sound: false }, version: 1 })))
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()))
  await p.goto('http://localhost:8000/play/rummy'); await p.getByRole('status').filter({ hasText: /online/i }).waitFor().catch(() => {})
  await p.waitForTimeout(400)
  for (let i = 1; i < bots; i++) await p.click('[data-click="lobby.bots"][data-v="1"]').catch(() => {})
  await p.click('[data-click="lobby.create"]'); await p.waitForTimeout(3000)
  await p.screenshot({ path: `shots/rr-${label}-1.png` })
  // wait for my turn, draw, select two cards
  for (let i = 0; i < 40; i++) { if (await p.locator('.rr-closed-deck.rr-can-act').count()) break; await p.waitForTimeout(500) }
  await p.click('.rr-closed-deck').catch(e => errs.push('draw ' + e.message)); await p.waitForTimeout(900)
  const cards = p.locator('.rr-hcard'); await cards.nth(0).click(); await cards.nth(1).click(); await p.waitForTimeout(300)
  await p.screenshot({ path: `shots/rr-${label}-2.png` })
  await ctx.close()
}
console.log(errs.join('\n') || 'no errors')
await b.close()
