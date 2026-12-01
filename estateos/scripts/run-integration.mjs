// Runs the integration suite under Electron's Node so the native SQLite module matches.
import { spawnSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

const dir = mkdtempSync(join(tmpdir(), 'eos-int-'))
const r = spawnSync(electron, ['node_modules/vitest/vitest.mjs', 'run', '-c', 'vitest.integration.config.ts'], { stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', EOS_TEST_DIR: dir } })
process.exit(r.status ?? 1)
