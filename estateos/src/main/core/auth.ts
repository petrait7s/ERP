/** Local authentication: Argon2id password hashing (WASM, no native deps), lockout, PIN quick-unlock. */
import { argon2id, argon2Verify } from 'hash-wasm'
import { randomBytes } from 'node:crypto'
import { APP_CONFIG } from '@shared/app-config'
import type { Row, SessionInfo } from '@shared/ipc'
import { db } from '../db/manager'
import { E } from './errors'
import { getDeviceId, getSession, setSession, unlockSession, type Ctx } from './context'
import { audit } from './audit'

export async function hashPassword(pw: string): Promise<string> {
  return argon2id({ password: pw, salt: randomBytes(16), parallelism: 1, iterations: 3, memorySize: 19456, hashLength: 32, outputType: 'encoded' })
}

export async function verifyPassword(pw: string, hash: string | null | undefined): Promise<boolean> {
  if (!hash) return false
  try {
    return await argon2Verify({ password: pw, hash })
  } catch {
    return false
  }
}

export function passwordProblem(pw: string): string | null {
  if (pw.length < 8) return 'Password must be at least 8 characters.'
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Password must contain letters and numbers.'
  return null
}

async function companiesFor(): Promise<{ id: string; name: string }[]> {
  const rows = (await db().db.selectFrom('companies').select(['id', 'name']).where('deleted_at', 'is', null).orderBy('created_at', 'asc').execute()) as Row[]
  return rows.map((r) => ({ id: r.id, name: r.name }))
}

async function buildSession(user: Row, companyId?: string): Promise<SessionInfo> {
  const q = db().db
  const role = (await q.selectFrom('roles').selectAll().where('id', '=', user.role_id).executeTakeFirst()) as Row | undefined
  let perms: string[] = []
  try {
    perms = role?.permissions ? JSON.parse(role.permissions) : []
  } catch {}
  const companies = await companiesFor()
  const company = companies.find((c) => c.id === companyId) ?? companies[0]
  if (!company) throw E.rule('No company is set up.')
  let projectAccess: string[] = []
  try {
    projectAccess = user.project_access ? JSON.parse(user.project_access) : []
  } catch {}
  const ctx: Ctx = {
    userId: user.id,
    userName: user.full_name,
    companyId: company.id,
    permissions: perms,
    projectAccess: Array.isArray(projectAccess) ? projectAccess : [],
    deviceId: getDeviceId(),
    lang: user.language === 'bn' ? 'bn' : 'en'
  }
  setSession(ctx)
  return {
    userId: user.id,
    username: user.username,
    fullName: user.full_name,
    roleId: user.role_id,
    roleName: role?.name ?? '',
    permissions: perms,
    companyId: company.id,
    companyName: company.name,
    companies,
    language: ctx.lang,
    projectAccess: ctx.projectAccess,
    mustChangePassword: Number(user.must_change_password) === 1
  }
}

export async function login(username: string, password: string, companyId?: string): Promise<SessionInfo> {
  const q = db().db
  const user = (await q.selectFrom('users').selectAll().where('username', '=', username.trim().toLowerCase()).where('deleted_at', 'is', null).executeTakeFirst()) as Row | undefined
  const fail = E.auth('Incorrect username or password.')
  if (!user) {
    await verifyPassword(password, '$argon2id$v=19$m=19456,t=3,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')
    throw fail
  }
  if (Number(user.is_active) !== 1) throw E.auth('This user account is disabled.')
  if (user.locked_until && user.locked_until > new Date().toISOString()) {
    const mins = Math.ceil((new Date(user.locked_until).getTime() - Date.now()) / 60000)
    throw E.auth(`Too many failed attempts. Try again in ${mins} minute${mins > 1 ? 's' : ''}.`)
  }
  const ok = await verifyPassword(password, user.password_hash)
  if (!ok) {
    const attempts = Number(user.failed_attempts || 0) + 1
    const patch: Row = { failed_attempts: attempts }
    if (attempts >= APP_CONFIG.maxLoginAttempts) {
      patch.locked_until = new Date(Date.now() + APP_CONFIG.lockoutMinutes * 60000).toISOString()
      patch.failed_attempts = 0
    }
    await q.updateTable('users').set(patch).where('id', '=', user.id).execute()
    throw fail
  }
  await q.updateTable('users').set({ failed_attempts: 0, locked_until: null, last_login: new Date().toISOString() }).where('id', '=', user.id).execute()
  const s = await buildSession(user, companyId)
  const ctx = getSession()!
  await audit(q, ctx, 'login', 'users', user.id, `${user.full_name} signed in`)
  return s
}

export async function currentSessionInfo(): Promise<SessionInfo | null> {
  const s = getSession()
  if (!s) return null
  const user = (await db().db.selectFrom('users').selectAll().where('id', '=', s.userId).executeTakeFirst()) as Row | undefined
  if (!user) return null
  return buildSession(user, s.companyId)
}

export async function switchCompany(companyId: string): Promise<SessionInfo> {
  const s = getSession()
  if (!s) throw E.auth()
  const user = (await db().db.selectFrom('users').selectAll().where('id', '=', s.userId).executeTakeFirst()) as Row
  return buildSession(user, companyId)
}

export async function changePassword(current: string, next: string): Promise<void> {
  const s = getSession()
  if (!s) throw E.auth()
  const q = db().db
  const user = (await q.selectFrom('users').selectAll().where('id', '=', s.userId).executeTakeFirst()) as Row
  if (!(await verifyPassword(current, user.password_hash))) throw E.validation('Current password is incorrect.')
  const p = passwordProblem(next)
  if (p) throw E.validation(p)
  await q.updateTable('users').set({ password_hash: await hashPassword(next), must_change_password: 0, updated_at: new Date().toISOString() }).where('id', '=', user.id).execute()
  await audit(q, s, 'password', 'users', user.id, 'Password changed')
}

export async function setPin(pin: string): Promise<void> {
  const s = getSession()
  if (!s) throw E.auth()
  if (!/^\d{4,6}$/.test(pin)) throw E.validation('PIN must be 4–6 digits.')
  await db().db.updateTable('users').set({ pin_hash: await hashPassword(pin) }).where('id', '=', s.userId).execute()
}

export async function unlock(p: { pin?: string; password?: string }): Promise<boolean> {
  const s = getSession()
  if (!s) throw E.auth()
  const user = (await db().db.selectFrom('users').selectAll().where('id', '=', s.userId).executeTakeFirst()) as Row
  const ok = (p.pin && (await verifyPassword(p.pin, user.pin_hash))) || (p.password && (await verifyPassword(p.password, user.password_hash)))
  if (!ok) throw E.auth(p.pin ? 'Incorrect PIN.' : 'Incorrect password.')
  unlockSession()
  return true
}
