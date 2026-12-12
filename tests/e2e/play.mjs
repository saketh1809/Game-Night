import { chromium, devices } from 'playwright'
const B = 'http://localhost:8000'
const browser = await chromium.launch({ args: ['--no-sandbox'] })
const errs = []
async function player(name, device) {
  const ctx = await browser.newContext(device ? { ...device } : { viewport: { width: 1280, height: 860 } })
  await ctx.addInitScript((n) => localStorage.setItem('gn-settings', JSON.stringify({ state: { displayName: n, sound: false }, version: 1 })), name)
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errs.push(`[${name}] PAGEERROR ${e.message}\n${e.stack}`))
  page.on('console', (m) => { if (m.type() === 'error') errs.push(`[${name}] ${m.text()}`) })
  return { ctx, page }
}
const step = async (label, fn) => { try { await fn(); console.log('OK  ', label) } catch (e) { console.log('FAIL', label, e.message.split('\n').slice(0,6).join(' | ')) } }
const which = process.argv[2] || 'all'

if (which === 'all' || which === 'ludo') await step('ludo vs computer', async () => {
  const { page, ctx } = await player('Solo')
  await page.goto(B + '/play/ludo'); await page.getByRole('status').filter({ hasText: /online/i }).waitFor()
  await page.getByRole('button', { name: /Start game/ }).click()
  await page.waitForURL(/\/room\//)
  for (let i = 0; i < 6; i++) {
    const roll = page.getByRole('button', { name: 'Roll', exact: true })
    if (await roll.isVisible().catch(() => false) && await roll.isEnabled()) { await roll.click(); await page.waitForTimeout(900) }
    const mv = page.locator('.ludo-token.can-move').first()
    if (await mv.count()) { await mv.click(); await page.waitForTimeout(900) }
    await page.waitForTimeout(600)
  }
  await page.screenshot({ path: 'ludo.png' })
  await ctx.close()
})

if (which === 'all' || which === 'snakes') await step('snakes online: desktop + iPhone, reactions, reload', async () => {
  const host = await player('Desk')
  const guest = await player('Phone', devices['iPhone 13'])
  await host.page.goto(B + '/play/snakes'); await host.page.getByRole('status').filter({ hasText: /online/i }).waitFor()
  await host.page.getByRole('radio', { name: /Play Online/ }).click()
  await host.page.getByRole('button', { name: /Create private room/ }).click()
  await host.page.waitForURL(/\/room\/[A-Z0-9]{6}$/)
  await guest.page.goto(host.page.url())
  await guest.page.getByRole('button', { name: 'Join' }).click()
  await host.page.getByText('Phone', { exact: true }).waitFor()
  await host.page.screenshot({ path: 'room-lobby.png' })
  await guest.page.getByRole('button', { name: "I'm ready" }).click()
  await host.page.getByRole('button', { name: 'Start game' }).click()
  for (const p of [host.page, guest.page]) await p.getByRole('button', { name: /Roll the dice/ }).first().waitFor()
  const hostTurn = await host.page.getByRole('button', { name: 'Roll the dice', exact: true }).last().isEnabled().catch(() => false)
  const mover = hostTurn ? host.page : guest.page
  const watcher = hostTurn ? guest.page : host.page
  await mover.getByRole('button', { name: 'Roll the dice', exact: true }).last().click()
  await watcher.getByText(/Square \d+|Finished/).first().waitFor()
  await guest.page.getByRole('button', { name: 'Send a reaction' }).click()
  await guest.page.getByRole('button', { name: /Fire/ }).click()
  await host.page.getByText('🔥').waitFor({ timeout: 5000 })
  await host.page.waitForTimeout(1200)
  await host.page.screenshot({ path: 'snakes.png' })
  await guest.page.screenshot({ path: 'snakes-phone.png' })
  await guest.page.reload()
  await guest.page.getByRole('button', { name: /Roll the dice/ }).first().waitFor({ timeout: 15000 })
  await guest.page.getByText('Desk').first().waitFor()
  await host.ctx.close(); await guest.ctx.close()
})

if (which === 'all' || which === 'rummy') await step('rummy vs computer: draw to 14, discard to 13', async () => {
  const { page, ctx } = await player('Solo')
  await page.goto(B + '/play/rummy'); await page.getByRole('status').filter({ hasText: /online/i }).waitFor()
  await page.getByRole('button', { name: 'Start game' }).click()
  await page.locator('.rr-count-chip.rr-c13').waitFor({ timeout: 15000 })
  await page.getByText('Draw a card').waitFor({ timeout: 30000 })
  await page.screenshot({ path: 'rummy.png' })
  await page.getByRole('button', { name: /Draw from closed deck/ }).click()
  await page.locator('.rr-count-chip.rr-c14').waitFor()
  await page.locator('[data-card]').first().click()
  await page.locator('[data-click="rm.discard"]').click()
  await page.locator('.rr-count-chip.rr-c13').waitFor()
  // select three cards and group them: a labelled group appears
  await page.locator('[data-card]').nth(0).click(); await page.locator('[data-card]').nth(1).click(); await page.locator('[data-card]').nth(2).click()
  await page.locator('[data-click="rm.group"]').click()
  await page.locator('.rr-group .rr-badge').first().waitFor()
  if (await page.locator('[data-card]').count() !== 13) throw new Error('card count changed after group')
  // sort + drag a card into another group
  await page.getByRole('button', { name: /Sort/ }).click()
  await page.waitForTimeout(500)
  const cards = page.locator('[data-card]')
  const a = await cards.nth(0).boundingBox(); const b = await cards.nth(12).boundingBox()
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down()
  await page.mouse.move(a.x + 40, a.y - 10, { steps: 5 }); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 10 })
  await page.screenshot({ path: 'rummy-drag.png' })
  await page.mouse.up()
  await page.waitForTimeout(600)
  if (await page.locator('[data-card]').count() !== 13) throw new Error('card count changed after drag')
  await page.screenshot({ path: 'rummy-after.png' })
  await ctx.close()
})

if (which === 'all' || which === 'sudoku') await step('sudoku solo: place, notes, hint, undo, reload resume', async () => {
  const { page, ctx } = await player('Solo')
  await page.goto(B + '/play/sudoku/solo?difficulty=easy')
  await page.getByRole('grid', { name: 'Sudoku board' }).waitFor()
  const empty = page.locator('.sdk-cell:not(.is-given)').first()
  await empty.click()
  await page.keyboard.press('5')
  await page.getByRole('button', { name: /Hint/ }).click()
  await page.waitForTimeout(300)
  await page.keyboard.press('n'); await page.locator('.sdk-cell:not(.is-given)').nth(8).click(); await page.keyboard.press('3'); await page.keyboard.press('7')
  await page.screenshot({ path: 'sudoku.png' })
  await page.getByRole('button', { name: /Undo/ }).click()
  await page.waitForTimeout(300)
  await page.goto(B + '/')
  await page.getByText(/Sudoku · /).first().waitFor()
  await page.screenshot({ path: 'home-continue.png' })
  await ctx.close()
})

if (which === 'all' || which === 'taboo') await step('taboo quick + party', async () => {
  const { page, ctx } = await player('Solo')
  await page.goto(B + '/play/taboo/quick')
  await page.locator('.tb-card-word').waitFor()
  const w1 = await page.locator('.tb-card-word').textContent()
  await page.locator('.tb-stage').click(); await page.waitForTimeout(400)
  const w2 = await page.locator('.tb-card-word').textContent()
  if (w1 === w2) throw new Error('word did not change')
  await page.locator('.tb-card-list li').first().waitFor()
  if (await page.getByRole('button', { name: /Pass|Skip/ }).count()) throw new Error('pass button still there')
  await page.screenshot({ path: 'taboo-quick.png' })
  await page.goto(B + '/play/taboo/party')
  await page.getByRole('button', { name: 'Start game' }).click()
  await page.getByRole('button', { name: /Start .*turn/ }).click()
  if (await page.getByRole('button', { name: /^Pass/ }).count()) throw new Error('party pass still there')
  await page.getByRole('button', { name: 'Correct' }).click()
  await page.waitForTimeout(200)
  await page.screenshot({ path: 'taboo-party.png' })
  await ctx.close()
})

if (which === 'all' || which === 'tabooOnline') await step('three browsers in one Taboo room; only authorised see the word', async () => {
  const a = await player('Ann'); const b = await player('Ben', devices['Pixel 7']); const c = await player('Cat', devices['iPad Mini'])
  await a.page.goto(B + '/play/taboo'); await a.page.getByRole('status').filter({ hasText: /online/i }).waitFor()
  await a.page.getByRole('radio', { name: /Online Teams/ }).click()
  await a.page.getByRole('button', { name: /Create private room/ }).click()
  await a.page.waitForURL(/\/room\//)
  for (const p of [b.page, c.page]) { await p.goto(a.page.url()); await p.getByRole('button', { name: 'Join' }).click(); await p.getByRole('button', { name: "I'm ready" }).click() }
  await a.page.getByRole('button', { name: 'Start game' }).click()
  const pages = [a.page, b.page, c.page]
  let giver = null
  for (let i = 0; i < 30 && !giver; i++) { for (const p of pages) if (await p.getByRole('button', { name: 'Start my turn' }).isVisible().catch(() => false)) giver = p; if (!giver) await a.page.waitForTimeout(300) }
  if (!giver) throw new Error('no giver')
  await giver.getByRole('button', { name: 'Start my turn' }).click()
  await giver.locator('.tb-card-word').waitFor()
  const word = await giver.locator('.tb-card-word').textContent()
  let saw = 0
  for (const p of pages) { await p.waitForTimeout(300); if (await p.getByText(word, { exact: true }).isVisible().catch(() => false)) saw++ }
  if (saw === 3) throw new Error('everyone saw the word')
  await giver.screenshot({ path: 'taboo-online.png' })
  for (const x of [a, b, c]) await x.ctx.close()
})

if (which === 'all' || which === 'sudokuOnline') await step('sudoku race online', async () => {
  const a = await player('Ann'); const b = await player('Ben')
  await a.page.goto(B + '/play/sudoku'); await a.page.getByRole('status').filter({ hasText: /online/i }).waitFor()
  await a.page.getByRole('radio', { name: /Multiplayer/ }).click()
  await a.page.getByRole('button', { name: /Create private room/ }).click()
  await a.page.waitForURL(/\/room\//)
  await b.page.goto(a.page.url()); await b.page.getByRole('button', { name: 'Join' }).click(); await b.page.getByRole('button', { name: "I'm ready" }).click()
  await a.page.getByRole('button', { name: 'Start game' }).click()
  await a.page.getByRole('grid', { name: 'Sudoku board' }).waitFor()
  await a.page.locator('.sdk-cell:not(.is-given)').first().click()
  for (const d of '123456789') { await a.page.keyboard.press(d); await a.page.waitForTimeout(150); if (await a.page.locator('.sdk-cell.is-user:not(.is-wrong)').count()) break }
  await b.page.waitForTimeout(500)
  await a.page.screenshot({ path: 'sudoku-online.png' })
  await b.page.screenshot({ path: 'sudoku-online-b.png' })
  await a.ctx.close(); await b.ctx.close()
})

console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : 'no page errors')
await browser.close()
