/** Session and request context. The desktop app has one signed-in user per window/process. */
import { app } from 'electron'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { hasPerm } from '@shared/permissions'
import type { PermAction } from '@shared/schema'
import { E } from './errors'

export interface Ctx {
  userId: string
  userName: string
  companyId: string
  permissions: string[]
  projectAccess: string[]
  deviceId: string
  lang: 'en' | 'bn'
  /** Internal system context (seeding, schedulers): bypasses permission checks. */
  system?: boolean
  /** Demo seeding tags rows so they can be removed later. */
  demo?: boolean
}

interface Session extends Ctx {
  lastActivity: number
  locked: boolean
}

let session: Session | null = null
let deviceId: string | null = null

export function getDeviceId(): string {
  if (deviceId) return deviceId
  const f = join(app.getPath('userData'), 'device.json')
  try {
    if (existsSync(f)) deviceId = JSON.parse(readFileSync(f, 'utf8')).id
  } catch {}
  if (!deviceId) {
    deviceId = randomUUID()
    try {
      writeFileSync(f, JSON.stringify({ id: deviceId }))
    } catch {}
  }
  return deviceId
}

export function setSession(c: Ctx | null): void {
  session = c ? { ...c, lastActivity: Date.now(), locked: false } : null
}

export function getSession(): Session | null {
  return session
}

export function touch(): void {
  if (session && !session.locked) session.lastActivity = Date.now()
}

export function lockSession(): void {
  if (session) session.locked = true
}

export function unlockSession(): void {
  if (session) {
    session.locked = false
    session.lastActivity = Date.now()
  }
}

export function requireCtx(): Ctx {
  if (!session) throw E.auth()
  if (session.locked) throw E.auth('Session locked. Unlock to continue.')
  return session
}

export function systemCtx(companyId: string, opts: { demo?: boolean; userId?: string } = {}): Ctx {
  return {
    userId: opts.userId ?? 'system',
    userName: 'System',
    companyId,
    permissions: ['*'],
    projectAccess: [],
    deviceId: opts.demo ? 'demo' : getDeviceId(),
    lang: 'en',
    system: true,
    demo: opts.demo
  }
}

export function can(ctx: Ctx, module: string, action: PermAction | string): boolean {
  if (ctx.system) return true
  return hasPerm(ctx.permissions, module, action)
}

export function assertCan(ctx: Ctx, module: string, action: PermAction | string): void {
  if (!can(ctx, module, action)) throw E.forbidden()
}

export function canSeeSensitive(ctx: Ctx): boolean {
  return ctx.system || ctx.permissions.includes('*') || ctx.permissions.includes('sensitive.view')
}

export function nowIso(): string {
  return new Date().toISOString()
}
