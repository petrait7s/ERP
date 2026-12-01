import { test, expect, _electron as electron, type Page, type ElectronApplication } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let app: ElectronApplication
let page: Page
const shots = process.env.EOS_SHOTS

async function shot(name: string) {
  if (shots) await page.screenshot({ path: join(shots, `${name}.png`) })
}

test.beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'eos-e2e-'))
  app = await electron.launch({ args: ['.', '--no-sandbox'], env: { ...process.env, EOS_USER_DATA: dir, NODE_ENV: 'production' } })
  page = await app.firstWindow()
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message))
  page.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text()))
  await page.setViewportSize({ width: 1440, height: 900 }).catch(() => undefined)
})
test.afterAll(async () => {
  await app?.close()
})

test('setup wizard with demo data, then login', async () => {
  await page.getByText('Set up EstateOS').first().waitFor({ timeout: 30000 })
  await shot('01-setup')
  await page.getByLabel('Company name').fill('Shanta Demo Developers Ltd')
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByLabel('Full name').fill('Admin User')
  const pw = page.locator('input[type=password]')
  await pw.nth(0).fill('Admin@1234')
  await pw.nth(1).fill('Admin@1234')
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Finish' }).click()
  await page.getByText(/Good (morning|afternoon|evening)/).waitFor({ timeout: 120000 })
  await page.waitForTimeout(1500)
  await shot('02-dashboard')
})

test('booking: open bookings list and a booking record', async () => {
  await page.getByRole('link', { name: 'Bookings & sales' }).click()
  await page.getByRole('row').nth(2).waitFor({ timeout: 20000 })
  await shot('03-bookings')
  await page.getByRole('row').nth(2).dblclick()
  await page.getByText('Installment schedule').first().waitFor({ timeout: 20000 })
  await shot('04-booking')
})

test('availability chart and booking wizard', async () => {
  await page.getByRole('link', { name: 'Unit availability chart' }).click()
  await page.getByText('Floor 5').first().waitFor({ timeout: 20000 })
  await shot('05-stack')
  await page.getByRole('link', { name: /New sale/ }).click()
  await page.getByText('Pick from the availability chart').waitFor()
  await shot('06-wizard')
})

test('collection receipt and print preview', async () => {
  await page.getByRole('link', { name: /Collections/ }).click()
  await page.getByRole('row').nth(2).waitFor({ timeout: 20000 })
  await page.getByRole('row').nth(2).dblclick()
  await page.getByRole('button', { name: 'Print' }).click()
  await page.getByRole('menuitem', { name: 'Money receipt' }).click()
  await page.locator('iframe[title="print preview"]').waitFor({ timeout: 20000 })
  await page.waitForTimeout(800)
  await shot('07-receipt-print')
  await page.getByRole('button', { name: 'Close' }).last().click()
})

test('PO to bill and ledger reports', async () => {
  await page.getByRole('link', { name: 'Purchase bills' }).click()
  await page.getByRole('row').nth(2).waitFor({ timeout: 20000 })
  await shot('08-bills')
  await page.getByRole('link', { name: 'Report center' }).click()
  await page.getByText('Trial balance', { exact: true }).first().click()
  await page.getByText('Cash in hand').first().waitFor({ timeout: 20000 })
  await shot('09-trial-balance')
})

test('settings database and language switch', async () => {
  await page.keyboard.press('Control+K')
  await page.getByPlaceholder(/Search or run/).fill('Settings')
  await page.keyboard.press('Enter')
  await page.getByText('Company profile & letterhead').waitFor()
  await page.getByText('Database', { exact: true }).first().click()
  await page.getByText('Connect a server database').waitFor()
  await shot('10-settings-db')
  await expect(page.getByText('Current database').first()).toBeVisible()
})
