import { describe, it, expect, beforeAll } from 'vitest'
import { openDatabase, db } from '../../src/main/db/manager'
import { registerAllModules } from '../../src/main/modules'
import { runSetup } from '../../src/main/seed/system'
import { login } from '../../src/main/core/auth'
import { requireCtx } from '../../src/main/core/context'
import { loadDemo, removeDemo } from '../../src/main/seed/demo'
import { runReport, listReports } from '../../src/main/reports'
import { dashboard } from '../../src/main/dashboard'
import { renderPrint, TEMPLATE_KEYS } from '../../src/main/print/templates'
import { saveEntity, runAction, listEntity, getEntityRecord } from '../../src/main/core/entity-service'
import { verifyChain } from '../../src/main/core/audit'
import { createBackup, verifyBackup } from '../../src/main/core/backup'
import { migrateTo } from '../../src/main/db/migrate-data'
import { ENTITIES } from '../../src/shared/schema'
import { todayISO } from '../../src/shared/bd'

describe('end-to-end business flow (SQLite)', () => {
  let companyId = ''
  beforeAll(async () => {
    registerAllModules()
    await openDatabase({ engine: 'sqlite', file: `${process.env.EOS_TEST_DIR ?? '/tmp'}/flow-${Date.now()}.db` })
    const r = await runSetup({ company: { name: 'Test Developers Ltd' }, fiscalYearStart: '2026-07-01', language: 'en', admin: { username: 'admin', full_name: 'Admin', password: 'Admin@1234' }, demo: false })
    companyId = r.companyId
    await login('admin', 'Admin@1234')
  })

  it('loads demo data and the ledger balances', async () => {
    const t = Date.now()
    await loadDemo(companyId)
    console.log('demo load ms', Date.now() - t)
    const ctx = requireCtx()
    const tb = await runReport(ctx, 'trial_balance', { as_of: todayISO() })
    expect(tb.totals!.debit).toBe(tb.totals!.credit)
    expect(tb.rows.length).toBeGreaterThan(15)
    const units = await listEntity(ctx, { entity: 'units', limit: 1 })
    expect(units.total).toBeGreaterThan(200)
    const cust = await listEntity(ctx, { entity: 'customers', limit: 1 })
    expect(cust.total).toBeGreaterThanOrEqual(120)
    const bs = await runReport(ctx, 'balance_sheet', { as_of: todayISO() })
    const assets = bs.rows.find((r) => r.name === 'Total assets')!.amount
    const le = bs.rows.find((r) => r.name === 'LIABILITIES + EQUITY')!.amount
    expect(assets).toBe(le)
  })

  it('books a flat, collects money, and posts to the ledger', async () => {
    const ctx = requireCtx()
    const unit = (await listEntity(ctx, { entity: 'units', filters: [{ field: 'status', op: 'eq', value: 'available' }, { field: 'type', op: 'eq', value: 'flat' }], limit: 1 })).rows[0]
    const cust = (await saveEntity(ctx, { entity: 'customers', data: { name: 'Test Buyer', mobile: '01711223344', nid: '1234567890' } })).row
    const plan = (await listEntity(ctx, { entity: 'payment_plans', limit: 1 })).rows[0]
    const b = (await saveEntity(ctx, { entity: 'bookings', data: { booking_date: todayISO(), project_id: unit.project_id, unit_id: unit.id, customer_id: cust.id, payment_plan_id: plan.id }, lines: { installments: [] } })).row
    await runAction(ctx, 'bookings', b.id, 'activate')
    const rec = await getEntityRecord(ctx, 'bookings', b.id)
    expect(rec.row.status).toBe('active')
    expect(rec.lines.installments.reduce((s, l) => s + l.amount, 0)).toBe(rec.row.net_price)
    const cash = (await listEntity(ctx, { entity: 'bank_accounts', filters: [{ field: 'type', op: 'eq', value: 'cash' }] })).rows[0]
    const r = (await saveEntity(ctx, { entity: 'receipts', data: { date: todayISO(), customer_id: cust.id, booking_id: b.id, amount: rec.lines.installments.find((l) => l.kind === 'booking_money')!.amount, method: 'cash', bank_account_id: cash.id } })).row
    await runAction(ctx, 'receipts', r.id, 'post')
    const after = await getEntityRecord(ctx, 'bookings', b.id)
    expect(after.row.paid_total).toBe(rec.lines.installments.find((l) => l.kind === 'booking_money')!.amount)
    const bm = after.lines.installments.find((l) => l.kind === 'booking_money')!
    expect(bm.status).toBe('paid')
    const html = await renderPrint(db().db, ctx, { template: 'money_receipt', entity: 'receipts', id: r.id, lang: 'bn' })
    expect(html.html).toContain('মানি রিসিপ্ট')
    const tb = await runReport(ctx, 'trial_balance', { as_of: todayISO() })
    expect(tb.totals!.debit).toBe(tb.totals!.credit)
  })

  it('runs every report and dashboard without errors', async () => {
    const ctx = requireCtx()
    const list = listReports(ctx)
    expect(list.length).toBeGreaterThanOrEqual(80)
    const firstProject = (await listEntity(ctx, { entity: 'projects', limit: 1 })).rows[0]
    const firstBuilding = (await listEntity(ctx, { entity: 'buildings', limit: 1 })).rows[0]
    const firstAccount = (await listEntity(ctx, { entity: 'accounts', filters: [{ field: 'system_key', op: 'eq', value: 'cash' }] })).rows[0]
    const bank = (await listEntity(ctx, { entity: 'bank_accounts', limit: 1 })).rows[0]
    const item = (await listEntity(ctx, { entity: 'items', limit: 1 })).rows[0]
    const quote = (await listEntity(ctx, { entity: 'quotations', limit: 1 })).rows[0]
    const cust = (await listEntity(ctx, { entity: 'customers', limit: 1 })).rows[0]
    const failures: string[] = []
    for (const r of list) {
      try {
        await runReport(ctx, r.id, { project_id: firstProject.id, building_id: firstBuilding.id, account_id: firstAccount.id, bank_account_id: bank.id, item_id: item.id, quotation_id: quote?.id, party_type: 'customer', party_id: cust.id, from: '2024-01-01', to: todayISO(), as_of: todayISO(), month: todayISO().slice(0, 7), months: 12 })
      } catch (e) {
        if (!(r.id === 'comparative_statement' && !quote)) failures.push(`${r.id}: ${(e as Error).message}`)
      }
    }
    expect(failures).toEqual([])
    for (const k of ['owner', 'sales', 'accounts', 'site', 'store'] as const) {
      const d = await dashboard(ctx, k)
      expect(d.kpis.length).toBeGreaterThan(3)
    }
  })

  it('renders every print template and generic printouts', async () => {
    const ctx = requireCtx()
    const failures: string[] = []
    for (const e of ENTITIES.filter((x) => x.prints?.length)) {
      const row = (await listEntity(ctx, { entity: e.name, limit: 1 })).rows[0]
      if (!row) continue
      for (const p of e.prints!) {
        try {
          const h = await renderPrint(db().db, ctx, { template: p.id, entity: e.name, id: row.id, lang: 'en' })
          expect(h.html.length).toBeGreaterThan(500)
        } catch (err) {
          failures.push(`${e.name}/${p.id}: ${(err as Error).message}`)
        }
      }
    }
    for (const e of ENTITIES.filter((x) => !x.child).slice(0, 40)) {
      const row = (await listEntity(ctx, { entity: e.name, limit: 1 })).rows[0]
      if (!row) continue
      try {
        await renderPrint(db().db, ctx, { template: '__generic__', entity: e.name, id: row.id })
      } catch (err) {
        failures.push(`generic ${e.name}: ${(err as Error).message}`)
      }
    }
    expect(failures).toEqual([])
    expect(TEMPLATE_KEYS.length).toBeGreaterThan(25)
  })

  it('keeps an intact audit chain and makes verifiable backups', async () => {
    const ctx = requireCtx()
    const v = await verifyChain(db().db, ctx.companyId)
    expect(v.ok).toBe(true)
    const b = await createBackup({ kind: 'manual', password: 'secret123' })
    const ok = await verifyBackup(b.file, 'secret123')
    expect(ok.ok).toBe(true)
  })

  it('migrates all data to another database with verification', async () => {
    const r = await migrateTo({ engine: 'sqlite', file: `${process.env.EOS_TEST_DIR ?? '/tmp'}/migrated-${Date.now()}.db` })
    expect(r.error).toBeUndefined()
    expect(r.ok).toBe(true)
    expect(r.tables.every((t) => t.checksumOk && t.source === t.target)).toBe(true)
  })

  it('removes demo data', async () => {
    const n = await removeDemo(companyId)
    expect(n).toBeGreaterThan(1000)
    const ctx = requireCtx()
    const tb = await runReport(ctx, 'trial_balance', { as_of: todayISO() })
    expect(tb.totals!.debit).toBe(tb.totals!.credit)
  })
})
