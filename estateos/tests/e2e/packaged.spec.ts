import { test, _electron as electron } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
test.skip(!process.env.EOS_PACKAGED, 'set EOS_PACKAGED to the unpacked executable')
test('packaged app starts and opens the database', async () => {
  const app = await electron.launch({ executablePath: process.env.EOS_PACKAGED!, args: ['--no-sandbox'], env: { ...process.env, EOS_USER_DATA: mkdtempSync(join(tmpdir(), 'eos-pkg-')) } })
  const page = await app.firstWindow()
  await page.getByText('Set up EstateOS').first().waitFor({ timeout: 30000 })
  await app.close()
})
