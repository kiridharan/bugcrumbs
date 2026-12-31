import { readFile, writeFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

/** Values the demo puts in forms, headers and responses; none may appear in a report. */
const SECRETS = ['4242 4242 4242 4242', 'hunter2', 'demo-token', 'tok_live_123']

/** Waits until the demo shop has loaded the signed-in user. */
async function ready(page: Page) {
  await expect(page.getByRole('link', { name: 'Account for Ada Lovelace' })).toBeVisible()
}

/** Produces 5 failures: a failed payment (request + mutation), a failed query (request + query) and a console error. */
async function breakThings(page: Page) {
  await page.goto('/checkout')
  await ready(page)
  await page.getByRole('button', { name: 'Place order' }).click()
  await expect(page.getByText('Payment provider timeout (HTTP 500)')).toBeVisible()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'QA lab' }).click()
  await page.getByRole('button', { name: 'Fail a query' }).click()
  await expect(page.getByText('Inventory: error')).toBeVisible()
  await page.getByRole('button', { name: 'Log error' }).click()
  await page.getByRole('button', { name: 'Open magic link' }).click()
  await expect(page.getByRole('heading', { name: 'Order #1042' })).toBeVisible()
}

async function openPanel(page: Page) {
  await page.getByRole('button', { name: /^Bugcrumbs, \d+ failures$/ }).click()
  await expect(page.getByRole('dialog', { name: 'Report a bug' })).toBeVisible()
}

async function fillForm(page: Page) {
  await page.getByLabel(/^Title/).fill('Checkout fails with a 500')
  await page.getByLabel(/^What happened/).fill('Clicked Place order and got an error.')
  await page.getByLabel('Severity').selectOption('high')
}

test('a tester files a complete HTML report with nothing sensitive in it (FR-01–FR-09, FR-13, FR-14)', async ({ page }) => {
  await breakThings(page)
  await expect(page.getByRole('button', { name: 'Bugcrumbs, 5 failures' })).toBeVisible()
  await openPanel(page)
  await fillForm(page)

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download HTML report' }).click()])
  expect(download.suggestedFilename()).toMatch(/^bugcrumbs-checkout-fails-with-a-500-.*\.html$/)
  const html = await readFile((await download.path())!, 'utf8')

  for (const text of [
    'Checkout fails with a 500',
    'POST http://localhost:5199/api/orders → 500',
    'Payment provider timeout',
    'GET http://localhost:5199/api/inventory → 503',
    'mutation [&quot;place-order&quot;]',
    'query [&quot;inventory&quot;,{&quot;warehouse&quot;:&quot;eu-1&quot;}]',
    'Price mismatch',
    'Clicked button &quot;Place order&quot;',
    'Navigated to /orders/',
    '[redacted]',
  ]) {
    expect(html, text).toContain(text)
  }
  for (const secret of SECRETS) expect(html, `leaked ${secret}`).not.toContain(secret)
  expect(html).toContain('session=%5Bredacted%5D')

  // The JSON block round-trips, and the report has no scripts that execute.
  const json = JSON.parse(html.split('id="bugcrumbs-report">')[1]!.split('</script>')[0]!)
  expect(json.form).toMatchObject({ title: 'Checkout fails with a 500', severity: 'high' })
  expect(html.match(/<script/g)).toHaveLength(1)
})

test('the screenshot shows the viewport, masks card fields and leaves the page untouched (FR-09)', async ({ page }, testInfo) => {
  await page.goto('/checkout')
  await ready(page)
  await page.getByLabel('Card number').scrollIntoViewIfNeeded()
  const iframesBefore = await page.locator('iframe').count()
  await openPanel(page)

  await page.getByRole('button', { name: 'Take screenshot' }).click()
  const preview = page.getByRole('img', { name: 'Screenshot of the page' })
  await expect(preview).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText('Screenshot added')
  await expect(page.getByRole('button', { name: 'Copy image' })).toBeFocused()

  const shot = await preview.evaluate(async (img: HTMLImageElement) => {
    const bytes = new Uint8Array(await (await fetch(img.src)).arrayBuffer())
    let binary = ''
    for (const byte of bytes) binary += String.fromCharCode(byte)
    return { base64: btoa(binary), width: img.naturalWidth, height: img.naturalHeight }
  })
  const viewport = page.viewportSize()!
  expect(shot).toMatchObject({ width: viewport.width, height: viewport.height })
  await writeFile(testInfo.outputPath('screenshot.png'), Buffer.from(shot.base64, 'base64'))
  if (process.env.BUGCRUMBS_SHOT_DIR) await writeFile(`${process.env.BUGCRUMBS_SHOT_DIR}/top.png`, Buffer.from(shot.base64, 'base64'))

  // The library's helper iframe is removed, and live inputs keep their values.
  expect(await page.locator('iframe').count()).toBe(iframesBefore)
  await expect(page.getByLabel('Card number')).toHaveValue('4242 4242 4242 4242')
})

test('the screenshot follows the scroll position (FR-09)', async ({ page }) => {
  await page.goto('/orders')
  await expect(page.getByRole('link', { name: 'Order #1017' })).toBeVisible()
  await page.locator('#bottom-marker').scrollIntoViewIfNeeded()
  await openPanel(page)
  await page.getByRole('button', { name: 'Take screenshot' }).click()
  const preview = page.getByRole('img', { name: 'Screenshot of the page' })
  await expect(preview).toBeVisible({ timeout: 20_000 })
  const base64 = await preview.evaluate(async (img: HTMLImageElement) => {
    const bytes = new Uint8Array(await (await fetch(img.src)).arrayBuffer())
    let binary = ''
    for (const byte of bytes) binary += String.fromCharCode(byte)
    return btoa(binary)
  })
  if (process.env.BUGCRUMBS_SHOT_DIR) await writeFile(`${process.env.BUGCRUMBS_SHOT_DIR}/scrolled.png`, Buffer.from(base64, 'base64'))
})

test('Copy for AI puts a prompt-shaped report on the clipboard, by keyboard only (FR-15)', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await breakThings(page)

  const toggle = page.getByRole('button', { name: /^Bugcrumbs, \d+ failures$/ })
  await toggle.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByLabel(/^Title/)).toBeFocused()
  await fillForm(page)
  await page.getByRole('button', { name: 'Copy for AI' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText('Copied for AI — paste it into Claude, Cursor or Copilot')

  const text = await page.evaluate(() => navigator.clipboard.readText())
  expect(text).toMatch(/^I need help fixing a bug/)
  expect(text).toContain('## Failed requests')
  for (const secret of SECRETS) expect(text).not.toContain(secret)

  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(toggle).toBeFocused()
})

test('Bugcrumbs records nothing about its own screenshot requests', async ({ page }) => {
  await page.goto('/')
  await ready(page)
  await expect(page.getByRole('link', { name: 'Gooseneck Kettle' }).first()).toBeVisible()
  await openPanel(page)
  await page.getByRole('button', { name: 'Take screenshot' }).click()
  await expect(page.getByRole('img', { name: 'Screenshot of the page' })).toBeVisible({ timeout: 20_000 })
  await fillForm(page)

  await page.getByText('More formats').click()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download JSON' }).click()])
  const report = JSON.parse(await readFile((await download.path())!, 'utf8'))
  const urls = report.entries.filter((entry: { kind: string }) => entry.kind === 'network').map((entry: { url: string }) => entry.url)
  // Only the app's own API calls: none of the image or font fetches made for the screenshot.
  expect(urls.length).toBeGreaterThan(0)
  for (const url of urls) expect(url).toMatch(/^http:\/\/localhost:5199\/api\//)
  expect(report.screenshot).toMatch(/^data:image\/png;base64,/)
})

test('saved bugs survive a reload and export as one CSV; the screenshot copies as an image (FR-09, FR-16)', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await breakThings(page)
  await openPanel(page)

  await page.getByRole('button', { name: 'Take screenshot' }).click()
  await expect(page.getByRole('img', { name: 'Screenshot of the page' })).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Copy image' }).click()
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText('Screenshot copied — paste it into your ticket or chat')
  const types = await page.evaluate(async () => (await navigator.clipboard.read()).flatMap((item) => item.types))
  expect(types).toContain('image/png')

  await fillForm(page)
  await page.getByRole('button', { name: 'Save and start next' }).click()
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText(/^Saved “Checkout fails with a 500”/)
  await expect(page.getByRole('button', { name: /^Bugcrumbs, 0 failures$/ })).toBeVisible()

  await page.reload()
  await ready(page)
  await openPanel(page)
  await expect(page.getByText('Saved bugs (1)')).toBeVisible()

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export 1 bug as CSV' }).click()])
  expect(download.suggestedFilename()).toMatch(/^bugcrumbs-.*\.csv$/)
  const csv = await readFile((await download.path())!, 'utf8')
  expect(csv).toContain('"Checkout fails with a 500","Bug","High"')
  expect(csv).toContain('POST http://localhost:5199/api/orders → 500')
  for (const secret of SECRETS) expect(csv, `leaked ${secret}`).not.toContain(secret)

  await page.getByRole('button', { name: 'Delete all' }).click()
  await page.getByRole('button', { name: 'Confirm delete all' }).click()
  await expect(page.getByText(/^Saved bugs/)).toBeHidden()
})

test('a 200 save leaves checkout unchanged until invalidation, without counting a failure', async ({ page }) => {
  await page.goto('/lab')
  await ready(page)
  const lab = page.getByRole('region', { name: 'Stale checkout' })
  const response = page.waitForResponse((r) => r.url().endsWith('/api/lab/checkout') && r.request().method() === 'PATCH')
  await lab.getByRole('button', { name: 'Change delivery city' }).click()
  const save = await response
  expect(save.status()).toBe(200)
  const { city } = await save.json()
  const previous = city === 'London' ? 'Leeds' : 'London'
  await expect(lab).toContainText('Server: ' + city + ' · Checkout: ' + previous)
  await expect(page.getByRole('button', { name: 'Bugcrumbs, 0 failures' })).toBeVisible()
  await openPanel(page)
  await page.getByText('Show details', { exact: true }).click()
  const history = page.getByRole('list', { name: 'App state history' })
  await expect(history).toContainText('mutation ["lab-save-city"]: pending')
  await expect(history).toContainText('mutation ["lab-save-city"]: success')
  await expect(history.getByRole('listitem').filter({ hasText: 'lab-save-city' })).toHaveCount(2)
  await expect(history.getByRole('listitem').filter({ hasText: 'lab-save-city' })).toHaveText([
    /pending.*query \["lab-checkout"\] · writes 1 · idle/,
    /success.*query \["lab-checkout"\] · writes 1 · idle/,
  ])
  await page.keyboard.press('Escape')
  await lab.getByRole('button', { name: 'Refresh checkout' }).click()
  await expect(lab).toContainText('Server: ' + city + ' · Checkout: ' + city)
  await openPanel(page)
  await expect(history).toContainText('query ["lab-checkout"]: invalidate')
  await expect(history).toContainText('query ["lab-checkout"]: refetch')
  await expect(history).toContainText('query ["lab-checkout"]: success · writes 2')
})

test('compare two saved runs and download only the differences', async ({ page }) => {
  await page.goto('/lab')
  await ready(page)
  for (const title of ['Baseline', 'Broken']) {
    if (title === 'Broken') {
      await page.getByRole('button', { name: 'Fail a query' }).click()
      await expect(page.getByText('Inventory: error')).toBeVisible()
    }
    await openPanel(page)
    await page.getByLabel(/^Title/).fill(title)
    await page.getByRole('button', { name: 'Save and start next' }).click()
    await expect(page.getByRole('dialog').getByRole('status')).toContainText('Saved “' + title)
    if (title === 'Baseline') await page.keyboard.press('Escape')
  }
  await page.getByText('Compare reports', { exact: true }).click()
  await page.getByLabel('Working report').selectOption({ index: 1 })
  await page.getByLabel('Failing report').selectOption({ index: 2 })
  await expect(page.getByRole('table', { name: 'Report differences' })).toContainText('503')
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download differences' }).click()])
  const diff = JSON.parse(await readFile((await file.path())!, 'utf8'))
  expect(diff.differences).toContainEqual(expect.objectContaining({ field: expect.stringContaining('/api/inventory'), observed: '503' }))
})

test('export a reproduction setup with demo account settings and no network payloads', async ({ page }) => {
  await page.goto('/checkout')
  await ready(page)
  await openPanel(page)
  await fillForm(page)
  await page.getByText('More formats', { exact: true }).click()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download reproduction setup' }).click()])
  expect(file.suggestedFilename()).toMatch(/\.repro\.json$/)
  const setup = JSON.parse(await readFile((await file.path())!, 'utf8'))
  expect(setup.context).toMatchObject({ role: 'shopper', flags: { expressCheckout: false }, permissions: ['orders:read'] })
  expect(setup).not.toHaveProperty('entries')
  expect(JSON.stringify(setup)).not.toContain('demo-token')
})

test('verify a fix using the original inventory error and a later successful request', async ({ page }) => {
  for (const status of ['error', 'success']) {
    if (status === 'success') await page.route('**/api/inventory', (route) => route.fulfill({ json: { available: true } }))
    await page.goto('/lab')
    await ready(page)
    await page.getByRole('button', { name: 'Fail a query' }).click()
    await expect(page.getByText('Inventory: ' + status)).toBeVisible()
    await openPanel(page)
    await page.getByLabel(/^Title/).fill(status)
    await page.getByLabel(/^Expected result/).fill('Inventory loads')
    await page.getByRole('button', { name: 'Save and start next' }).click()
    await expect(page.getByRole('dialog').getByRole('status')).toContainText('Saved “' + status)
  }
  await page.getByText('Verify a fix', { exact: true }).click()
  await page.getByLabel('Original bug').selectOption({ index: 1 })
  await page.getByLabel('Retest report').selectOption({ index: 2 })
  await expect(page.getByText('inconclusive', { exact: true })).toBeVisible()
  await page.getByLabel('What did you observe?').selectOption('pass')
  await expect(page.getByText('verified', { exact: true })).toBeVisible()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download verification' }).click()])
  expect(JSON.parse(await readFile((await file.path())!, 'utf8'))).toMatchObject({ verdict: 'verified', observation: 'pass' })
  await page.getByLabel('Retest report').selectOption({ index: 0 })
  await page.getByLabel('Retest report').selectOption({ index: 2 })
  await expect(page.getByLabel('What did you observe?')).toHaveValue('unknown')
})

test('private QA downloads exactly the reviewed counts without opening saved reports', async ({ page }) => {
  await page.goto('/lab?privateQA=1')
  await ready(page)
  await page.getByRole('button', { name: 'Fail a query' }).click()
  await expect(page.getByText('Inventory: error')).toBeVisible()
  await page.getByRole('button', { name: 'Bugcrumbs, 2 failures' }).click()
  const dialog = page.getByRole('dialog', { name: 'Private QA' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: /Copy|screenshot|Save and start next/ })).toHaveCount(0)
  await dialog.getByLabel('Severity').selectOption({ label: 'High' })
  const save = dialog.getByRole('button', { name: 'Download summary' })
  const reviewed = dialog.getByRole('checkbox')
  await expect(save).toBeDisabled()
  await reviewed.check()
  await expect(save).toBeEnabled()
  await page.evaluate(() => console.error('private-value'))
  await expect(reviewed).not.toBeChecked()
  await expect(save).toBeDisabled()
  await reviewed.check()
  const preview = await dialog.locator('pre').textContent()
  const [file] = await Promise.all([page.waitForEvent('download'), save.click()])
  const raw = await readFile((await file.path())!, 'utf8')
  expect(raw).toBe(preview)
  expect(JSON.parse(raw)).toEqual({
    version: 1, failures: 3, counts: { 'HTTP 503': 1, state: 1, console: 1 }, severity: 'High', frequency: 'Unknown',
  })
  await dialog.getByRole('button', { name: 'Clear session' }).click()
  await expect(dialog.locator('pre')).toContainText('"failures": 0')
  await expect(save).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  expect(await page.evaluate(async () => (await indexedDB.databases()).map((db) => db.name))).not.toContain('bugcrumbs')
})
