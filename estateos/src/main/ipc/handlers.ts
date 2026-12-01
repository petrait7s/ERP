/** Wires every typed IPC method to services. Validation (Zod), auth and error mapping happen in one place. */
import { app, ipcMain, shell, type BrowserWindow } from 'electron'
import { readFileSync, statSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { ZodError } from 'zod'
import type { ApiMethod, ApiParams, ApiResult, Row, RpcResponse, StackData } from '@shared/ipc'
import { APP_CONFIG } from '@shared/app-config'
import { getEntity } from '@shared/schema'
import { normalizeBdMobile, todayISO } from '@shared/bd'
import { SCHEMAS, PUBLIC_METHODS } from './schemas'
import { log, redact } from '../log'
import { AppError, E } from '../core/errors'
import { assertCan, getDeviceId, getSession, requireCtx, setSession, touch, lockSession, systemCtx } from '../core/context'
import { db, describeConfig, loadDbConfig, saveDbConfig, schemaVersion, testConnection, closeDatabase, openDatabase, defaultSqliteFile, hasDb } from '../db/manager'
import { SCHEMA_VERSION } from '../db/migrations'
import { migrateTo } from '../db/migrate-data'
import { login, currentSessionInfo, changePassword, setPin, unlock, switchCompany, hashPassword, passwordProblem } from '../core/auth'
import { listEntity, getEntityRecord, saveEntity, saveEntityInTx, deleteEntities, restoreEntities, lookup, runAction, entityDefaults, tx } from '../core/entity-service'
import { findWhere, findById, patchRow, insertRow, displayOf, type Q } from '../core/repo'
import { getSettings, setSettings, getMeta } from '../core/settings'
import { audit, verifyChain, resetAuditCache } from '../core/audit'
import { actOnApproval } from '../core/approvals'
import { scanAlerts } from '../core/notify'
import { attachViaDialog, openDocument, documentDataUrl, deleteDocument, saveDocumentAs, pickImage } from '../core/documents'
import { listBackups, createBackup, restoreBackup, restoreFromDialog, exportBackupTo, verifyBackup } from '../core/backup'
import { licenseStatus, activate, assertWritable } from '../core/license'
import { checkForUpdates, downloadUpdate, installUpdate } from '../core/updater'
import { exportGrid, IMPORT_KINDS, parseImport, commitImport, importTemplate, exportBoq, importBoq } from '../core/excel'
import { runSetup } from '../seed/system'
import { listReports, runReport } from '../reports'
import { dashboard } from '../dashboard'
import { renderPrint } from '../print/templates'
import { htmlToPdf, htmlToPrinter } from '../print/render'
import { previewSchedule, quickBook, customerStatement } from '../modules/sales'
import { postOpening, runDepreciation, closeFiscalYear, createFiscalYear } from '../modules/accounts'
import { stockBalance } from '../modules/inventory'
import { clearLedgerCache } from '../modules/ledger'
import { resourcesDir } from '../env'
import { loadDemo, removeDemo, demoLoaded } from '../seed/demo'

type Handler<M extends ApiMethod> = (p: ApiParams<M>) => Promise<ApiResult<M>> | ApiResult<M>
const handlers: Partial<Record<ApiMethod, Handler<any>>> = {}
function h<M extends ApiMethod>(m: M, fn: Handler<M>) {
  handlers[m] = fn
}

const WRITE_METHODS = new Set<ApiMethod>(['entity.save', 'entity.delete', 'entity.action', 'sales.quickBook', 'users.save', 'roles.save', 'accounts.opening', 'accounts.depreciation', 'import.commit', 'boq.import', 'documents.attach'])

let mainWindow: BrowserWindow | null = null

export function emit(event: string, payload: unknown): void {
  mainWindow?.webContents.send('event', event, payload)
}

export function registerIpc(win: BrowserWindow): void {
  mainWindow = win
  ipcMain.removeHandler('rpc')
  ipcMain.handle('rpc', async (e, method: ApiMethod, params: unknown): Promise<RpcResponse<unknown>> => {
    if (e.senderFrame?.url && !e.senderFrame.url.startsWith('file:') && !e.senderFrame.url.startsWith('http://localhost')) return { ok: false, error: { code: 'FORBIDDEN', message: 'Untrusted sender' } }
    const fn = handlers[method]
    const schema = SCHEMAS[method]
    if (!fn || !schema) return { ok: false, error: { code: 'NOT_FOUND', message: `Unknown method ${method}` } }
    try {
      const p = schema.parse(params ?? undefined)
      if (!PUBLIC_METHODS.has(method)) {
        requireCtx()
        touch()
      }
      if (WRITE_METHODS.has(method)) await assertWritable()
      const data = await fn(p)
      return { ok: true, data }
    } catch (err) {
      if (err instanceof AppError) return { ok: false, error: { code: err.code, message: err.message, details: err.details } }
      if (err instanceof ZodError) return { ok: false, error: { code: 'VALIDATION', message: 'Invalid request: ' + err.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ') } }
      const msg = (err as Error)?.message ?? String(err)
      log.error(`IPC ${method} failed`, msg, redact(params))
      const friendly = /UNIQUE constraint|duplicate key/i.test(msg) ? 'A record with the same unique value already exists.' : /FOREIGN KEY/i.test(msg) ? 'This record is linked to other records.' : /SQLITE_BUSY|database is locked/i.test(msg) ? 'The database is busy. Please try again.' : `Unexpected error: ${msg}`
      return { ok: false, error: { code: 'INTERNAL', message: friendly } }
    }
  })
  ipcMain.removeAllListeners('window')
  ipcMain.on('window', (_e, action: string) => {
    if (action === 'minimize') win.minimize()
    else if (action === 'maximize') {
      if (win.isMaximized()) win.unmaximize()
      else win.maximize()
    }
    else if (action === 'close') win.close()
    else if (action === 'devtools' && !app.isPackaged) win.webContents.toggleDevTools()
  })
  ipcMain.removeHandler('window:isMaximized')
  ipcMain.handle('window:isMaximized', () => win.isMaximized())
}

// ------------------------------------------------------------------ app & setup
h('app.info', async () => {
  const c = loadDbConfig()
  return {
    name: APP_CONFIG.name,
    version: app.getVersion(),
    schemaVersion: hasDb() ? await schemaVersion() : SCHEMA_VERSION,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
    arch: process.arch,
    userData: app.getPath('userData'),
    dbEngine: c.engine,
    dbLabel: describeConfig(c),
    isPackaged: app.isPackaged,
    setupDone: hasDb() ? !!(await getMeta('setup_done')) : false,
    deviceId: getDeviceId()
  }
})
h('app.diagnostics', async () => {
  const c = loadDbConfig()
  const lines = [
    `${APP_CONFIG.name} ${app.getVersion()} (schema ${hasDb() ? await schemaVersion() : '?'})`,
    `Electron ${process.versions.electron} · Chrome ${process.versions.chrome} · Node ${process.versions.node}`,
    `OS ${process.platform} ${process.arch} · ${process.getSystemVersion?.() ?? ''}`,
    `Database: ${describeConfig({ ...c, password: undefined })}`,
    `Memory: ${Math.round(process.memoryUsage().rss / 1048576)} MB`,
    `Device: ${getDeviceId()}`,
    `Time: ${new Date().toISOString()}`
  ]
  try {
    const logFile = log.transports.file.getFile().path
    const tail = readFileSync(logFile, 'utf8').split('\n').slice(-60).join('\n')
    lines.push('', '--- recent log ---', tail)
  } catch {}
  return lines.join('\n')
})
h('app.openLogs', async () => {
  await shell.openPath(join(app.getPath('userData'), 'logs'))
  return true
})
h('app.geo', async () => JSON.parse(readFileSync(join(resourcesDir(), 'bd-geo.json'), 'utf8')))
h('app.relaunch', async () => {
  app.relaunch()
  app.exit(0)
  return true
})
h('setup.status', async () => {
  const done = !!(await getMeta('setup_done'))
  const u = await db().db.selectFrom('users').select(['id']).where('deleted_at', 'is', null).executeTakeFirst()
  return { done, hasUsers: !!u, dbEngine: db().engine }
})
h('setup.run', async (p) => {
  await runSetup(p)
  await login(p.admin.username, p.admin.password)
  if (p.demo) {
    const s = getSession()!
    await loadDemo(s.companyId)
  }
  return { ok: true }
})

// ------------------------------------------------------------------ auth
h('auth.login', async (p) => login(p.username, p.password, p.companyId))
h('auth.logout', async () => {
  const s = getSession()
  if (s) await audit(db().db, s, 'logout', 'users', s.userId, `${s.userName} signed out`)
  setSession(null)
  return true
})
h('auth.me', async () => (getSession() ? currentSessionInfo() : null))
h('auth.changePassword', async (p) => {
  await changePassword(p.current, p.next)
  return true
})
h('auth.setPin', async (p) => {
  await setPin(p.pin)
  return true
})
h('auth.unlock', async (p) => unlock(p))
h('auth.activity', async () => {
  if (getSession() && !getSession()!.locked) touch()
  return { locked: !!getSession()?.locked }
})
h('auth.lock', async () => {
  lockSession()
  return true
})
h('auth.switchCompany', async (p) => switchCompany(p.companyId))

// ------------------------------------------------------------------ entities
h('entity.list', async (p) => listEntity(requireCtx(), p))
h('entity.get', async (p) => getEntityRecord(requireCtx(), p.entity, p.id))
h('entity.save', async (p) => {
  const ctx = requireCtx()
  if (['users', 'roles', 'companies', 'number_series', 'approval_rules', 'print_templates', 'tax_rates'].includes(p.entity)) assertCan(ctx, 'admin', 'settings')
  if (p.entity === 'users' || p.entity === 'roles') throw E.forbidden('Use the Users & roles screen.')
  if (p.entity === 'companies') {
    const r = await tx((q) => saveEntityInTx(q, { ...ctx, system: true }, p))
    return { id: r.id, row: r }
  }
  return saveEntity(ctx, p)
})
h('entity.delete', async (p) => ({ deleted: await deleteEntities(requireCtx(), p.entity, p.ids) }))
h('entity.restore', async (p) => ({ restored: await restoreEntities(requireCtx(), p.entity, p.ids) }))
h('entity.lookup', async (p) => {
  const ctx = requireCtx()
  assertCan(ctx, getEntity(p.entity).module, 'view')
  return lookup(ctx, p)
})
h('entity.action', async (p) => {
  const r = await runAction(requireCtx(), p.entity, p.id, p.action, p.params ?? {})
  return { ...r, ok: r.ok ?? true }
})
h('entity.defaults', async (p) => entityDefaults(requireCtx(), p.entity, p.context ?? {}))

h('search.global', async (p) => {
  const ctx = requireCtx()
  const q = p.q.trim()
  if (q.length < 2) return []
  const targets = ['customers', 'units', 'bookings', 'receipts', 'projects', 'leads', 'vendors', 'contractors', 'vouchers', 'purchase_orders', 'purchase_bills', 'employees', 'items', 'documents', 'landowners']
  const out: { entity: string; id: string; label: string; sub?: string }[] = []
  for (const t of targets) {
    const e = getEntity(t)
    if (!ctx.permissions.includes('*') && !ctx.permissions.some((x) => x === `${e.module}.view` || x === `${e.module}.*`)) continue
    const mobile = normalizeBdMobile(q)
    const res = await lookup(ctx, { entity: t, search: mobile && ['customers', 'leads'].includes(t) ? mobile : q, limit: 6 })
    for (const r of res) out.push({ entity: t, id: r.id, label: r.label, sub: `${e.label[0]}${r.sub ? ' · ' + r.sub : ''}` })
  }
  return out.slice(0, 60)
})

// ------------------------------------------------------------------ users & roles & settings
h('users.save', async (p) => {
  const ctx = requireCtx()
  assertCan(ctx, 'admin', 'users')
  return tx(async (q) => {
    const data: Row = { ...p.data }
    if (data.username) data.username = String(data.username).trim().toLowerCase()
    if (p.password) {
      const prob = passwordProblem(p.password)
      if (prob) throw E.validation(prob)
      data.password_hash = await hashPassword(p.password)
      if (!data.id) data.must_change_password = true
    } else if (!data.id) throw E.validation('Set a password for the new user.')
    if (data.id === ctx.userId && data.is_active === false) throw E.rule('You cannot disable your own account.')
    const r = await saveEntityInTx(q, { ...ctx, system: true }, { entity: 'users', data })
    return { id: r.id }
  })
})
h('users.resetPassword', async (p) => {
  const ctx = requireCtx()
  assertCan(ctx, 'admin', 'users')
  const prob = passwordProblem(p.password)
  if (prob) throw E.validation(prob)
  await db().db.updateTable('users').set({ password_hash: await hashPassword(p.password), must_change_password: 1, failed_attempts: 0, locked_until: null }).where('id', '=', p.id).execute()
  await audit(db().db, ctx, 'password', 'users', p.id, 'Password reset by administrator')
  return true
})
h('roles.save', async (p) => {
  const ctx = requireCtx()
  assertCan(ctx, 'admin', 'users')
  return tx(async (q) => {
    const ex = p.data.id ? await findById(q, ctx, 'roles', p.data.id) : null
    if (ex?.is_system && ex.name === 'Owner' && JSON.stringify(p.data.permissions) !== JSON.stringify(['*'])) throw E.locked('The Owner role always has full access.')
    const r = await saveEntityInTx(q, { ...ctx, system: true }, { entity: 'roles', data: p.data })
    return { id: r.id }
  })
})
h('settings.get', async (p) => getSettings(db().db, requireCtx(), p.keys))
h('settings.set', async (p) => {
  const ctx = requireCtx()
  assertCan(ctx, 'admin', 'settings')
  await tx(async (q) => {
    await setSettings(q, ctx, p.values)
    await audit(q, ctx, 'settings', 'settings', ctx.companyId, `Settings changed: ${Object.keys(p.values).join(', ')}`)
  })
  return true
})

// ------------------------------------------------------------------ dashboards & sales helpers
h('dashboard.get', async (p) => dashboard(requireCtx(), p.kind, p.projectId))
h('units.stack', async (p): Promise<StackData> => {
  const ctx = requireCtx()
  assertCan(ctx, 'sales', 'view')
  const q = db().db
  let buildings = await findWhere(q, ctx, 'buildings', { project_id: p.projectId }, { field: 'name' })
  if (p.buildingId) buildings = buildings.filter((b) => b.id === p.buildingId)
  const units = await findWhere(q, ctx, 'units', { project_id: p.projectId })
  const custIds = [...new Set(units.map((u) => u.customer_id).filter(Boolean))]
  const customers = new Map((custIds.length ? await findWhere(q, ctx, 'customers', { id: custIds }) : []).map((c) => [c.id, c.name]))
  const summary: StackData['summary'] = {}
  for (const u of units) {
    const s = (summary[u.status] ??= { count: 0, sft: 0, value: 0 })
    s.count++
    s.sft += Number(u.size_sft || 0)
    s.value += Number(u.total_price || 0)
  }
  return {
    buildings: buildings.map((b) => ({
      id: b.id,
      name: b.name,
      floors: Number(b.floors || 0),
      units: units
        .filter((u) => u.building_id === b.id)
        .map((u) => ({ id: u.id, code: u.code, floor: Number(u.floor), status: u.status, size_sft: Number(u.size_sft || 0), type: u.type, total_price: Number(u.total_price || 0), customer: customers.get(u.customer_id), facing: u.facing, hold_until: u.hold_until }))
    })),
    summary
  }
})
h('sales.preview', async (p) => {
  const ctx = requireCtx()
  return previewSchedule(db().db, ctx, p.data)
})
h('sales.quickBook', async (p) => {
  const ctx = requireCtx()
  assertCan(ctx, 'sales', 'create')
  if (p.activate) assertCan(ctx, 'sales', 'approve')
  const id = await tx((q) => quickBook(q, ctx, p.booking, p.customer, p.activate, saveEntityInTx, async (qq, c, entity, rid, action) => {
    const { runHookAction } = await import('../core/entity-service')
    return runHookAction(qq, c, entity, rid, action)
  }))
  return { bookingId: id }
})
h('sales.statement', async (p) => customerStatement(db().db, requireCtx(), p))
h('leads.kanban', async (p) => {
  const ctx = requireCtx()
  assertCan(ctx, 'crm', 'view')
  const where: Row = {}
  if (p.projectId) where.project_id = p.projectId
  if (p.assignedTo) where.assigned_to = p.assignedTo
  const rows = await findWhere(db().db, ctx, 'leads', where, { field: 'updated_at', dir: 'desc' })
  return rows.slice(0, 2000)
})
h('leads.move', async (p) => {
  const ctx = requireCtx()
  assertCan(ctx, 'crm', 'edit')
  await tx(async (q) => {
    await patchRow(q, ctx, 'leads', p.id, { stage: p.stage })
    await audit(q, ctx, 'update', 'leads', p.id, `Lead moved to ${p.stage}`)
  })
  return true
})
h('leads.checkDuplicate', async (p) => {
  const ctx = requireCtx()
  const m = normalizeBdMobile(p.mobile)
  if (!m) return []
  const leads = (await findWhere(db().db, ctx, 'leads', { mobile: m })).filter((x) => x.id !== p.excludeId)
  const customers = (await findWhere(db().db, ctx, 'customers', { mobile: m })).filter((x) => x.id !== p.excludeId)
  return [...leads.map((l) => ({ entity: 'leads', id: l.id, label: `${l.name} (${l.code})` })), ...customers.map((c) => ({ entity: 'customers', id: c.id, label: `${c.name} (${c.code})` }))]
})

// ------------------------------------------------------------------ bank reconciliation
h('bank.recon', async (p) => {
  const ctx = requireCtx()
  assertCan(ctx, 'accounts', 'view')
  const q = db().db
  const bank = await findById(q, ctx, 'bank_accounts', p.bankAccountId)
  if (!bank) throw E.notFound('Bank account')
  let sq: any = q.selectFrom('bank_statement_lines').selectAll().where('company_id', '=', ctx.companyId).where('deleted_at', 'is', null).where('bank_account_id', '=', bank.id).orderBy('date')
  let lq: any = q.selectFrom('voucher_lines as l').innerJoin('vouchers as v', 'v.id', 'l.voucher_id').select(['l.id', 'l.date', 'l.debit', 'l.credit', 'l.memo', 'l.reconciled', 'v.code', 'v.narration', 'v.reference']).where('l.company_id', '=', ctx.companyId).where('l.deleted_at', 'is', null).where('l.status', '=', 'posted').where('l.account_id', '=', bank.account_id).orderBy('l.date')
  if (p.from) {
    sq = sq.where('date', '>=', p.from)
    lq = lq.where('l.date', '>=', p.from)
  }
  if (p.to) {
    sq = sq.where('date', '<=', p.to)
    lq = lq.where('l.date', '<=', p.to)
  }
  const statement = (await sq.execute()) as Row[]
  const book = ((await lq.execute()) as Row[]).map((l): Row => ({ ...l, reconciled: Number(l.reconciled) === 1 }))
  const bookBal = book.reduce((s, l) => s + Number(l.debit) - Number(l.credit), 0)
  const lastStmt = statement.length ? Number(statement[statement.length - 1].balance || 0) : 0
  return { bank, statement, book, bookBalance: bookBal, statementBalance: lastStmt, unreconciledBook: book.filter((b) => !b.reconciled).reduce((s, l) => s + Number(l.debit) - Number(l.credit), 0) }
})
h('bank.match', async (p) => {
  const ctx = requireCtx()
  assertCan(ctx, 'accounts', 'edit')
  await tx(async (q) => {
    const st = await findById(q, ctx, 'bank_statement_lines', p.statementLineId)
    if (!st) throw E.notFound('Statement line')
    if (st.voucher_line_id) await q.updateTable('voucher_lines').set({ reconciled: 0, reconciled_on: null }).where('id', '=', st.voucher_line_id).execute()
    if (p.ignore) await patchRow(q, ctx, 'bank_statement_lines', st.id, { match_status: 'ignored', voucher_line_id: null })
    else if (p.voucherLineId) {
      await patchRow(q, ctx, 'bank_statement_lines', st.id, { match_status: 'matched', voucher_line_id: p.voucherLineId })
      await q.updateTable('voucher_lines').set({ reconciled: 1, reconciled_on: todayISO() }).where('id', '=', p.voucherLineId).execute()
    } else await patchRow(q, ctx, 'bank_statement_lines', st.id, { match_status: 'unmatched', voucher_line_id: null })
  })
  return true
})
h('bank.autoMatch', async (p) => {
  const ctx = requireCtx()
  assertCan(ctx, 'accounts', 'edit')
  return tx(async (q) => {
    const bank = await findById(q, ctx, 'bank_accounts', p.bankAccountId)
    if (!bank) throw E.notFound('Bank account')
    const st = (await findWhere(q, ctx, 'bank_statement_lines', { bank_account_id: bank.id, match_status: 'unmatched' })) as Row[]
    const book = (await q.selectFrom('voucher_lines').selectAll().where('company_id', '=', ctx.companyId).where('account_id', '=', bank.account_id).where('status', '=', 'posted').where((eb: any) => eb.or([eb('reconciled', '=', 0), eb('reconciled', 'is', null)])).execute()) as Row[]
    const used = new Set<string>()
    let matched = 0
    for (const s of st) {
      const amt = Number(s.deposit || 0) - Number(s.withdrawal || 0)
      const cand = book.filter((b) => !used.has(b.id) && Number(b.debit) - Number(b.credit) === amt).sort((a, b) => Math.abs(new Date(a.date).getTime() - new Date(s.date).getTime()) - Math.abs(new Date(b.date).getTime() - new Date(s.date).getTime()))[0]
      if (cand && Math.abs(new Date(cand.date).getTime() - new Date(s.date).getTime()) <= 10 * 86400000) {
        used.add(cand.id)
        await patchRow(q, ctx, 'bank_statement_lines', s.id, { match_status: 'matched', voucher_line_id: cand.id })
        await q.updateTable('voucher_lines').set({ reconciled: 1, reconciled_on: todayISO() }).where('id', '=', cand.id).execute()
        matched++
      }
    }
    return { matched }
  })
})

// ------------------------------------------------------------------ accounting periods
h('accounts.opening', async (p) => {
  const ctx = requireCtx()
  assertCan(ctx, 'accounts', 'approve')
  return { voucherId: await tx((q) => postOpening(q, ctx, p.date, p.lines)) }
})
h('accounts.depreciation', async (p) => {
  const ctx = requireCtx()
  assertCan(ctx, 'accounts', 'approve')
  return tx((q) => runDepreciation(q, ctx, p.upTo))
})
h('accounts.closeYear', async (p) => {
  const ctx = requireCtx()
  assertCan(ctx, 'accounts', 'approve')
  await createBackup({ kind: 'manual' })
  await tx((q) => closeFiscalYear(q, ctx, p.fiscalYearId))
  return true
})
h('accounts.lockPeriod', async (p) => {
  const ctx = requireCtx()
  assertCan(ctx, 'accounts', 'approve')
  await tx(async (q) => {
    await patchRow(q, ctx, 'fiscal_periods', p.periodId, { is_locked: p.locked })
    await audit(q, ctx, p.locked ? 'lock' : 'unlock', 'fiscal_periods', p.periodId, `Period ${p.locked ? 'locked' : 'unlocked'}`)
  })
  return true
})
h('accounts.createFiscalYear', async (p) => {
  const ctx = requireCtx()
  assertCan(ctx, 'accounts', 'approve')
  return { id: await tx((q) => createFiscalYear(q, ctx, p.startDate)) }
})

// ------------------------------------------------------------------ reports, export, print
h('reports.list', async () => listReports(requireCtx()))
h('reports.run', async (p) => runReport(requireCtx(), p.id, p.params))
h('reports.export', async (p) => {
  const ctx = requireCtx()
  const r = await runReport(ctx, p.id, p.params)
  if (p.format === 'pdf') {
    const html = await renderPrint(db().db, ctx, { template: 'grid', params: { result: r }, lang: ctx.lang })
    return htmlToPdf(html.html, r.title, html.landscape)
  }
  return exportGrid(r.title, r.columns, [...r.rows], p.format)
})
h('grid.export', async (p) => {
  const ctx = requireCtx()
  if (p.format === 'pdf') {
    const html = await renderPrint(db().db, ctx, { template: 'grid', params: { result: { title: p.title, columns: p.columns, rows: p.rows } }, lang: ctx.lang })
    return htmlToPdf(html.html, p.title, html.landscape)
  }
  return exportGrid(p.title, p.columns as any, p.rows, p.format)
})
h('print.html', async (p) => {
  const ctx = requireCtx()
  if (p.entity) assertCan(ctx, getEntity(p.entity).module, 'print')
  const r = await renderPrint(db().db, ctx, p)
  return { html: r.html, title: r.title }
})
h('print.pdf', async (p) => {
  const ctx = requireCtx()
  if (p.entity) assertCan(ctx, getEntity(p.entity).module, 'print')
  const r = await renderPrint(db().db, ctx, p)
  return htmlToPdf(r.html, r.title, r.landscape)
})
h('print.print', async (p) => {
  const ctx = requireCtx()
  if (p.entity) assertCan(ctx, getEntity(p.entity).module, 'print')
  const r = await renderPrint(db().db, ctx, p)
  return htmlToPrinter(r.html)
})

// ------------------------------------------------------------------ approvals & notifications
h('approvals.inbox', async (p) => {
  const ctx = requireCtx()
  const rows = await findWhere(db().db, ctx, 'approval_requests', p.status ? { status: p.status } : {}, { field: 'created_at', dir: 'desc' })
  return rows.slice(0, 500)
})
h('approvals.act', async (p) => {
  const ctx = requireCtx()
  await tx((q) => actOnApproval(q, ctx, p.id, p.decision, p.comment))
  return true
})
h('approvals.delegate', async (p) => {
  const ctx = requireCtx()
  await tx(async (q) => {
    await patchRow(q, ctx, 'approval_requests', p.id, { delegated_to: p.userId })
    await audit(q, ctx, 'delegate', 'approval_requests', p.id, 'Approval delegated')
  })
  return true
})
h('notifications.list', async (p) => {
  const ctx = requireCtx()
  let qb: any = db().db.selectFrom('notifications').selectAll().where('company_id', '=', ctx.companyId).where('deleted_at', 'is', null).where((eb: any) => eb.or([eb('user_id', 'is', null), eb('user_id', '=', ctx.userId)])).orderBy('created_at', 'desc')
  if (p.unreadOnly) qb = qb.where('is_read', '=', 0)
  const rows = (await db().paginate(qb, p.limit ?? 100, 0).execute()) as Row[]
  return rows.map((r) => ({ ...r, is_read: Number(r.is_read) === 1 }) as any)
})
h('notifications.markRead', async (p) => {
  const ctx = requireCtx()
  let qb: any = db().db.updateTable('notifications').set({ is_read: 1 }).where('company_id', '=', ctx.companyId)
  if (p.ids !== 'all') qb = qb.where('id', 'in', p.ids.length ? p.ids : ['-'])
  await qb.execute()
  return true
})
h('notifications.scan', async () => {
  const ctx = requireCtx()
  return { created: await tx((q) => scanAlerts(q, { ...ctx, system: true })) }
})

// ------------------------------------------------------------------ documents
h('documents.list', async (p) => {
  const ctx = requireCtx()
  assertCan(ctx, getEntity(p.entity).module, 'view')
  return findWhere(db().db, ctx, 'documents', { entity: p.entity, record_id: p.recordId }, { field: 'created_at', dir: 'desc' })
})
h('documents.attach', async (p) => {
  const ctx = requireCtx()
  assertCan(ctx, getEntity(p.entity).module, 'edit')
  return attachViaDialog(ctx, p)
})
h('documents.open', async (p) => {
  await openDocument(requireCtx(), p.id)
  return true
})
h('documents.preview', async (p) => {
  const ctx = requireCtx()
  const doc = await findById(db().db, ctx, 'documents', p.id)
  if (!doc) throw E.notFound('Document')
  const url = await documentDataUrl(doc, ctx)
  return url ? { dataUrl: url, mime: doc.mime } : null
})
h('documents.delete', async (p) => {
  await deleteDocument(requireCtx(), p.id)
  return true
})
h('documents.saveAs', async (p) => saveDocumentAs(requireCtx(), p.id))
h('image.pick', async () => pickImage())

// ------------------------------------------------------------------ backup, database
h('backup.list', async () => {
  assertCan(requireCtx(), 'admin', 'backup')
  return listBackups()
})
h('backup.create', async (p) => {
  const ctx = requireCtx()
  assertCan(ctx, 'admin', 'backup')
  emit('backup:status', { state: 'running' })
  try {
    const b = await createBackup({ password: p.password, kind: 'manual' })
    await audit(db().db, ctx, 'backup', 'settings', ctx.companyId, `Backup created: ${b.name}`)
    emit('backup:status', { state: 'done', file: b.file })
    return b
  } catch (e) {
    emit('backup:status', { state: 'error', error: (e as Error).message })
    throw e
  }
})
h('backup.restore', async (p) => {
  const ctx = requireCtx()
  assertCan(ctx, 'admin', 'backup')
  await restoreBackup(p.file, p.password)
  setSession(null)
  return true
})
h('backup.restoreFromFile', async (p) => {
  const ctx = requireCtx()
  assertCan(ctx, 'admin', 'backup')
  const ok = await restoreFromDialog(p.password)
  if (ok) setSession(null)
  return ok
})
h('backup.exportTo', async (p) => {
  assertCan(requireCtx(), 'admin', 'backup')
  return exportBackupTo(p.file)
})
h('backup.verify', async (p) => verifyBackup(p.file, p.password))
h('db.status', async () => {
  const c = loadDbConfig()
  if (!hasDb()) return { engine: c.engine, label: describeConfig(c), ok: false, detail: 'Not connected', schemaVersion: 'none' }
  const chk = await db().integrityCheck()
  let size: number | undefined
  if (c.engine === 'sqlite' && c.file && existsSync(c.file)) size = statSync(c.file).size
  return { engine: c.engine, label: describeConfig(c), ok: chk.ok, detail: chk.detail, schemaVersion: await schemaVersion(), sizeBytes: size }
})
h('db.getConfig', async () => {
  const c = loadDbConfig()
  return { ...c, password: c.password ? '••••••••' : undefined }
})
h('db.test', async (p) => {
  const cur = loadDbConfig()
  const cfg = p.password === '••••••••' ? { ...p, password: cur.password } : p
  return testConnection(cfg)
})
h('db.migrateTo', async (p) => {
  const ctx = requireCtx()
  assertCan(ctx, 'admin', 'database')
  await createBackup({ kind: 'pre-migration' })
  return migrateTo(p.config, (done, total, label) => emit('progress', { task: 'migrate', done, total, label }))
})
h('db.switch', async (p) => {
  const ctx = requireCtx()
  assertCan(ctx, 'admin', 'database')
  const cur = loadDbConfig()
  const cfg = p.config.password === '••••••••' ? { ...p.config, password: cur.password } : p.config
  await createBackup({ kind: 'pre-switch' })
  const test = await testConnection(cfg)
  if (!test.ok) throw E.rule('Cannot connect: ' + test.detail)
  let report = { ok: true, tables: [] as any[], durationMs: 0 } as Awaited<ReturnType<typeof migrateTo>>
  if (p.migrateData) {
    report = await migrateTo(cfg, (done, total, label) => emit('progress', { task: 'migrate', done, total, label }))
    if (!report.ok) return report
  }
  await audit(db().db, ctx, 'db-switch', 'settings', ctx.companyId, `Database switched to ${describeConfig({ ...cfg, password: undefined })}`)
  await closeDatabase()
  try {
    await openDatabase(cfg)
    saveDbConfig(cfg)
  } catch (e) {
    await openDatabase(cur)
    throw E.rule('Switch failed and the previous database was reopened: ' + (e as Error).message)
  }
  resetAuditCache()
  clearLedgerCache()
  setSession(null)
  emit('db:status', { ok: true, engine: cfg.engine, label: describeConfig(cfg) })
  return report
})
h('db.exportSqlite', async () => {
  const ctx = requireCtx()
  assertCan(ctx, 'admin', 'database')
  const { dialog, BrowserWindow } = await import('electron')
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  const r = await dialog.showSaveDialog(win, { defaultPath: `estateos-export-${todayISO()}.db`, filters: [{ name: 'SQLite', extensions: ['db'] }] })
  if (r.canceled || !r.filePath) return null
  if (existsSync(r.filePath)) throw E.validation('Choose a new file name (the file already exists).')
  return migrateTo({ engine: 'sqlite', file: r.filePath }, (done, total, label) => emit('progress', { task: 'export', done, total, label }))
})
h('db.integrity', async () => db().integrityCheck())

// ------------------------------------------------------------------ import
h('import.kinds', async () => IMPORT_KINDS.map((k) => ({ id: k.id, label: k.label, fields: k.fields.map((f) => ({ name: f.name, label: f.label, required: f.required })) })))
h('import.parse', async (p) => parseImport(p.kind))
h('import.commit', async (p) => {
  const ctx = requireCtx()
  const k = IMPORT_KINDS.find((x) => x.id === p.kind)
  if (k?.entity) assertCan(ctx, getEntity(k.entity).module, 'create')
  else assertCan(ctx, 'accounts', 'approve')
  return commitImport(ctx, p.kind, p.token, p.mapping, p.dryRun)
})
h('import.template', async (p) => importTemplate(p.kind))
h('boq.import', async (p) => {
  const ctx = requireCtx()
  assertCan(ctx, 'construction', 'create')
  return importBoq(ctx, p.projectId)
})
h('boq.export', async (p) => exportBoq(requireCtx(), p.projectId))

// ------------------------------------------------------------------ license, audit, updates, demo
h('license.status', async () => licenseStatus())
h('license.activate', async (p) => {
  const s = await activate(p.key)
  const ctx = getSession()
  if (ctx) await audit(db().db, ctx, 'license', 'settings', ctx.companyId, `License activated: ${s.licensee ?? ''}`)
  return s
})
h('audit.verify', async () => {
  const ctx = requireCtx()
  assertCan(ctx, 'admin', 'audit')
  return verifyChain(db().db, ctx.companyId)
})
h('updater.check', async () => checkForUpdates())
h('updater.download', async () => downloadUpdate())
h('updater.install', async () => installUpdate())
h('demo.status', async () => ({ loaded: await demoLoaded() }))
h('demo.load', async () => {
  const ctx = requireCtx()
  assertCan(ctx, 'admin', 'settings')
  await loadDemo(ctx.companyId)
  return true
})
h('demo.remove', async () => {
  const ctx = requireCtx()
  assertCan(ctx, 'admin', 'settings')
  await createBackup({ kind: 'manual' })
  return { removed: await removeDemo(ctx.companyId) }
})
h('stock.balance', async (p) => {
  const ctx = requireCtx()
  if (p.itemId) {
    const b = await stockBalance(db().db, ctx, p.itemId, p.storeId)
    return [{ item_id: p.itemId, ...b }]
  }
  return (await runReport(ctx, 'stock_balance', { store_id: p.storeId, as_of: todayISO() })).rows
})
h('progress.gantt', async (p) => {
  const ctx = requireCtx()
  return findWhere(db().db, ctx, 'milestones', { project_id: p.projectId }, { field: 'sequence' })
})

export function autoLockCheck(timeoutMin: number): void {
  const s = getSession()
  if (!s || s.locked || timeoutMin <= 0) return
  if (Date.now() - s.lastActivity > timeoutMin * 60000) {
    lockSession()
    emit('session:locked', { reason: 'timeout' })
  }
}

export { defaultSqliteFile, systemCtx, insertRow, displayOf }
export type { Q }
