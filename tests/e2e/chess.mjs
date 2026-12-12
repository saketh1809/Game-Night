import { chromium, devices } from 'playwright'
const B = 'http://localhost:8000'
const browser = await chromium.launch({ args: ['--no-sandbox'] })
const errs = []
async function player(name, device) {
  const ctx = await browser.newContext(device ? { ...device } : { viewport: { width: 1280, height: 860 } })
  await ctx.addInitScript((n) => localStorage.setItem('gn-settings', JSON.stringify({ state: { displayName: n, sound: false }, version: 1 })), name)
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errs.push(`[${name}] PAGEERROR ${e.message}`))
  page.on('console', (m) => { if (m.type() === 'error') errs.push(`[${name}] ${m.text()}`) })
  return { ctx, page }
}
const step = async (label, fn) => { try { await fn(); console.log('OK  ', label) } catch (e) { console.log('FAIL', label, e.message.split('\n')[0]) } }
const moves = (page) => page.locator('.move-list .mv').evaluateAll((els) => els.map((e) => e.textContent).filter(Boolean))

await step('chess vs computer: click move, drag move, bot replies, undo, exit confirm', async () => {
  const { page, ctx } = await player('Solo')
  await page.goto(B + '/play/chess'); await page.getByRole('status').filter({ hasText: /online/i }).waitFor()
  await page.click('[data-click="lobby.create"]')
  await page.locator('.chess-board').waitFor()
  await page.click('.csq[data-sq="e2"]'); await page.click('.csq[data-sq="e4"]')
  await page.waitForFunction(() => document.querySelectorAll('.move-list .mv').length >= 2 && [...document.querySelectorAll('.move-list .mv')].filter(e => e.textContent).length >= 2, null, { timeout: 10000 })
  // drag d2 -> d4
  const a = await page.locator('.csq[data-sq="d2"]').boundingBox(), b = await page.locator('.csq[data-sq="d4"]').boundingBox()
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 }); await page.mouse.up()
  await page.waitForFunction(() => [...document.querySelectorAll('.move-list .mv')].filter(e => e.textContent).length >= 4, null, { timeout: 10000 })
  const m = await moves(page)
  if (m[0] !== 'e4' || m[2] !== 'd4') throw new Error('moves ' + m)
  await page.screenshot({ path: 'shots/chess-play.png' })
  await page.click('[data-click="ch.act"][data-v=\'"undo"\']'); await page.waitForTimeout(600)
  const m2 = await moves(page)
  if (m2.length !== 2) throw new Error('undo ' + m2)
  await page.click('[aria-label="Back"]')
  await page.getByRole('heading', { name: 'Are you sure you want to exit?' }).waitFor()
  await page.getByRole('button', { name: 'Keep playing' }).click()
  await page.waitForTimeout(300)
  if (!page.url().includes('/room/')) throw new Error('left without confirm')
  await page.goBack()                          // browser back is guarded too
  await page.getByRole('heading', { name: 'Are you sure you want to exit?' }).waitFor()
  await page.getByRole('button', { name: 'Exit game' }).click()
  await page.waitForURL(/\/play\/chess/)
  await ctx.close()
})

await step('online chess: two players + spectator by room code', async () => {
  const A = await player('Ann'), Bp = await player('Ben', devices['iPhone 13']), C = await player('Cat', devices['Pixel 7'])
  await A.page.goto(B + '/play/chess'); await A.page.getByRole('status').filter({ hasText: /online/i }).waitFor()
  await A.page.click('[data-click="lobby.mode"][data-v=\'"online"\']')
  await A.page.click('[data-click="lobby.create"]'); await A.page.waitForURL(/\/room\//)
  const code = A.page.url().split('/room/')[1]
  await Bp.page.goto(`${B}/room/${code}`); await Bp.page.getByRole('button', { name: 'Join', exact: true }).click()
  await Bp.page.getByRole('button', { name: "I'm ready" }).click()
  await C.page.goto(`${B}/room/${code}`); await C.page.getByRole('button', { name: 'Join', exact: true }).click()
  await C.page.getByText('You are watching this room').waitFor()
  await A.page.getByText('Watching (1)').waitFor()
  await A.page.getByRole('button', { name: 'Start game' }).click()
  await C.page.locator('.chess-board').waitFor()
  await C.page.getByText(/Watching · White to move/).waitFor()
  const white = (await A.page.locator('.chess-player.bottom .cp-dot.is-w').count()) ? A : Bp
  const black = white === A ? Bp : A
  await white.page.click('.csq[data-sq="e2"]'); await white.page.click('.csq[data-sq="e4"]')
  await C.page.waitForFunction(() => [...document.querySelectorAll('.move-list .mv')].some(e => e.textContent === 'e4'))
  await black.page.click('.csq[data-sq="e7"]'); await black.page.click('.csq[data-sq="e5"]')
  await C.page.waitForFunction(() => [...document.querySelectorAll('.move-list .mv')].some(e => e.textContent === 'e5'))
  if (await C.page.locator('.csq.can-pick').count()) throw new Error('spectator can pick pieces')
  await C.page.screenshot({ path: 'shots/chess-spectator.png' })
  // draw offer + accept
  await white.page.click('[data-click="ch.act"][data-v=\'"offer_draw"\']')
  await black.page.getByRole('button', { name: 'Accept' }).click()
  await C.page.getByRole('heading', { name: 'Draw' }).waitFor()
  for (const p of [A, Bp, C]) await p.ctx.close()
})
console.log(errs.length ? errs.join('\n') : 'no page errors')
await browser.close()
