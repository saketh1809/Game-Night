import { chromium } from 'playwright'
const browser = await chromium.launch({ args: ['--no-sandbox'] })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } })
await ctx.addInitScript(() => localStorage.setItem('gn-settings', JSON.stringify({ state: { displayName: 'Tester', sound: false }, version: 1 })))
const page = await ctx.newPage()
const errs = []
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text()) })
page.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message + '\n' + e.stack))
const shot = async (n) => page.screenshot({ path: `${n}.png` })
await page.goto('http://localhost:8000/')
await page.waitForTimeout(1500)
await shot('home')
for (const g of ['rummy', 'sudoku', 'ludo', 'snakes', 'taboo', 'chess']) {
  await page.goto(`http://localhost:8000/play/${g}`)
  await page.waitForTimeout(700)
  await shot(`lobby-${g}`)
}
console.log(errs.join('\n') || 'no errors')
await browser.close()
