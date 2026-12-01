#!/usr/bin/env node
/**
 * Vendor-side license tool (never ship the private key).
 *   node scripts/license-tool.mjs init                      → new key pair; writes src/main/license-pubkey.ts and .license/private.pem
 *   node scripts/license-tool.mjs issue --licensee "ABC Developers Ltd" --expires 2027-12-31 [--machine XXXXX-...|*] [--edition Standard] [--seats 5]
 */
import { generateKeyPairSync, createPrivateKey, sign } from 'node:crypto'
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const args = process.argv.slice(2)
const cmd = args[0]
const opt = (n, d) => {
  const i = args.indexOf('--' + n)
  return i >= 0 ? args[i + 1] : d
}

if (cmd === 'init') {
  const keyFile = join(root, '.license', 'private.pem')
  if (existsSync(keyFile) && !args.includes('--force')) {
    console.error('A private key already exists at .license/private.pem (use --force to replace; old keys stop working).')
    process.exit(1)
  }
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  mkdirSync(join(root, '.license'), { recursive: true })
  writeFileSync(keyFile, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 })
  writeFileSync(
    join(root, 'src', 'main', 'license-pubkey.ts'),
    `/** Ed25519 public key that verifies license keys. Replace with: npm run license:init (see README → Licensing). */\nexport const LICENSE_PUBLIC_KEY = \`${publicKey.export({ type: 'spki', format: 'pem' }).trim()}\`\n`
  )
  console.log('New key pair created.\n  Private key: .license/private.pem  (keep it secret, back it up, never commit)\n  Public key written to src/main/license-pubkey.ts — rebuild the app.')
} else if (cmd === 'issue') {
  const licensee = opt('licensee')
  const expires = opt('expires')
  if (!licensee || !/^\d{4}-\d{2}-\d{2}$/.test(expires ?? '')) {
    console.error('Usage: issue --licensee "Name" --expires YYYY-MM-DD [--machine ID|*] [--edition Standard] [--seats 5]')
    process.exit(1)
  }
  const pk = createPrivateKey(readFileSync(join(root, '.license', 'private.pem')))
  const payload = Buffer.from(JSON.stringify({ licensee, expires, machine: opt('machine', '*'), edition: opt('edition', 'Standard'), seats: Number(opt('seats', 5)) }))
  const key = payload.toString('base64url') + '.' + sign(null, payload, pk).toString('base64url')
  console.log(key)
} else {
  console.log('Commands: init | issue (see header of this file)')
}
