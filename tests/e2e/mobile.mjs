import { chromium, devices } from 'playwright'
const B = 'http://localhost:8000'
const browser = await chromium.launch({ args: ['--no-sandbox'] })
const errs = []
for (const [label, dev] of [['phone', devices['Pixel 7']], ['phone-land', devices['Pixel 7 landscape']]]) {
  const ctx = await browser.newContext({ ...dev })
  await ctx.addInitScript(() => localStorage.setItem('gn-settings', JSON.stringify({ state: { displayName: 'Mo', sound: false, theme: 'dark' }, version: 1 })))
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errs.push(e.message))
  await page.goto(B + '/'); await page.waitForTimeout(1200)
  await page.screenshot({ path: `${label}-home.png` })
  await page.goto(B + '/play/rummy'); await page.getByRole('status').filter({ hasText: /online/i }).waitFor()
  await page.getByRole('button', { name: 'Start game' }).click()
  await page.getByText('13 cards').waitFor({ timeout: 15000 })
  await page.waitForTimeout(1800)
  await page.screenshot({ path: `${label}-rummy.png` })
  await page.goto(B + '/play/sudoku/solo?difficulty=hard'); await page.waitForTimeout(1000)
  await page.screenshot({ path: `${label}-sudoku.png` })
  await ctx.close()
}
console.log(errs.join('\n') || 'no page errors')
await browser.close()
