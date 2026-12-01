/**
 * Offline license: key = base64url(JSON payload) + "." + base64url(Ed25519 signature).
 * Payload: { licensee, edition, expires (YYYY-MM-DD), machine ('*' or machine id), seats }.
 * Without a key the app runs as a trial for APP_CONFIG.trialDays from first launch.
 */
import { createHash, verify, createPublicKey } from 'node:crypto'
import { hostname, cpus, networkInterfaces, platform, totalmem } from 'node:os'
import type { LicenseStatus } from '@shared/ipc'
import { APP_CONFIG } from '@shared/app-config'
import { daysBetween, todayISO } from '@shared/bd'
import { LICENSE_PUBLIC_KEY } from '../license-pubkey'
import { getMeta, setMeta } from './settings'
import { E } from './errors'

export function machineId(): string {
  const mac = Object.values(networkInterfaces())
    .flat()
    .find((i) => i && !i.internal && i.mac && i.mac !== '00:00:00:00:00:00')?.mac
  const raw = [hostname(), platform(), cpus()[0]?.model ?? '', Math.round(totalmem() / 1e9), mac ?? ''].join('|')
  return createHash('sha256').update(raw).digest('hex').slice(0, 20).toUpperCase().match(/.{1,5}/g)!.join('-')
}

interface Payload {
  licensee: string
  edition?: string
  expires: string
  machine?: string
  seats?: number
}

export function parseKey(key: string): Payload {
  const [p, s] = key.trim().split('.')
  if (!p || !s) throw E.license('License key format is invalid.')
  const data = Buffer.from(p, 'base64url')
  const ok = verify(null, data, createPublicKey(LICENSE_PUBLIC_KEY), Buffer.from(s, 'base64url'))
  if (!ok) throw E.license('License key signature is invalid.')
  const payload = JSON.parse(data.toString('utf8')) as Payload
  if (payload.machine && payload.machine !== '*' && payload.machine !== machineId()) throw E.license('This license key is bound to another computer.')
  return payload
}

export async function licenseStatus(): Promise<LicenseStatus> {
  const mid = machineId()
  const today = todayISO()
  let first = await getMeta('first_run')
  if (!first) {
    first = today
    await setMeta('first_run', first)
  }
  const key = await getMeta('license_key')
  if (key) {
    try {
      const p = parseKey(key)
      const left = daysBetween(today, p.expires)
      if (left >= 0) return { state: 'active', licensee: p.licensee, edition: p.edition ?? 'Standard', expires: p.expires, daysLeft: left, machineId: mid, message: `Licensed to ${p.licensee} until ${p.expires}` }
      if (-left <= APP_CONFIG.licenseGraceDays) return { state: 'grace', licensee: p.licensee, edition: p.edition, expires: p.expires, daysLeft: APP_CONFIG.licenseGraceDays + left, machineId: mid, message: `License expired on ${p.expires}. Grace period: ${APP_CONFIG.licenseGraceDays + left} day(s) left.` }
      return { state: 'expired', licensee: p.licensee, expires: p.expires, daysLeft: 0, machineId: mid, message: `License expired on ${p.expires}. Enter a renewal key.` }
    } catch (e) {
      return { state: 'invalid', daysLeft: 0, machineId: mid, message: (e as Error).message }
    }
  }
  const left = APP_CONFIG.trialDays - daysBetween(first, today)
  if (left >= 0) return { state: 'trial', daysLeft: left, machineId: mid, message: `Trial version — ${left} day(s) left.` }
  return { state: 'expired', daysLeft: 0, machineId: mid, message: 'The trial period has ended. Enter a license key to continue.' }
}

export async function activate(key: string): Promise<LicenseStatus> {
  parseKey(key)
  await setMeta('license_key', key.trim())
  return licenseStatus()
}

/** Writes are blocked when the license/trial has expired (reading, printing and backup still work). */
export async function assertWritable(): Promise<void> {
  const s = await licenseStatus()
  if (s.state === 'expired' || s.state === 'invalid') throw E.license(`${s.message} Data can still be viewed, printed and backed up.`)
}
