/** First-run setup: company, roles, chart of accounts, number series, tax rates, plans, admin user. */
import type { ApiParams } from '@shared/ipc'
import { DEFAULT_ROLES } from '@shared/permissions'
import { todayISO } from '@shared/bd'
import { db } from '../db/manager'
import { insertRow, newId, type Q } from '../core/repo'
import { systemCtx, type Ctx } from '../core/context'
import { setMeta, setSettings } from '../core/settings'
import { hashPassword, passwordProblem } from '../core/auth'
import { E } from '../core/errors'
import { seedChartOfAccounts } from '../modules/ledger'
import { createFiscalYear } from '../modules/accounts'
import { SERIES_PREFIX } from '../core/series'

export async function seedRoles(q: Q, ctx: Ctx): Promise<Record<string, string>> {
  const ids: Record<string, string> = {}
  for (const r of DEFAULT_ROLES) {
    const ex = (await q.selectFrom('roles').select(['id']).where('name', '=', r.name).where('deleted_at', 'is', null).executeTakeFirst()) as { id: string } | undefined
    if (ex) {
      ids[r.key] = ex.id
      continue
    }
    const row = await insertRow(q, ctx, 'roles', { name: r.name, description: r.description, permissions: r.permissions, is_system: true })
    ids[r.key] = row.id
  }
  return ids
}

export async function seedCompanyDefaults(q: Q, ctx: Ctx, fyStart: string): Promise<void> {
  await seedChartOfAccounts(q, ctx)
  for (const [series, prefix] of Object.entries(SERIES_PREFIX)) {
    await insertRow(q, ctx, 'number_series', { series, prefix, next_number: 1, padding: ['projects', 'customers', 'vendors', 'items', 'contractors', 'workers', 'equipment', 'employees', 'fixed_assets', 'leads', 'landowners'].includes(series) ? 4 : 5, include_year: !['projects', 'customers', 'vendors', 'items', 'contractors', 'workers', 'equipment', 'employees', 'fixed_assets', 'leads', 'landowners'].includes(series) })
  }
  const taxes: [string, string, number, string, string][] = [
    ['VAT on construction firm services', 'vat', 7.5, 'S004.00', 'contractor'],
    ['VAT on supply of goods (VDS)', 'vds', 7.5, 'S003.00', 'purchase'],
    ['VAT on flat sale (up to 1100 sft)', 'vat', 2, 'S001.10', 'sales'],
    ['VAT on flat sale (1101–1600 sft)', 'vat', 4.5, 'S001.20', 'sales'],
    ['VAT on flat sale (above 1600 sft)', 'vat', 4.5, 'S001.20', 'sales'],
    ['AIT on contractor payments', 'ait', 5, 'Sec. 89', 'contractor'],
    ['AIT on supply of goods', 'ait', 5, 'Sec. 89', 'purchase'],
    ['AIT on house rent (landowner)', 'ait', 5, 'Sec. 109', 'rent'],
    ['Tax on salary (as computed)', 'tds', 0, 'Sec. 86', 'salary']
  ]
  for (const [name, kind, rate, section, applies_to] of taxes) await insertRow(q, ctx, 'tax_rates', { name, kind, rate, section, applies_to, is_active: true })
  const plans: [string, string, number, number, number, string, number][] = [
    ['36-month standard plan', 'installment', 10, 20, 36, 'monthly', 0],
    ['24-month quick plan', 'installment', 15, 25, 24, 'monthly', 0],
    ['Quarterly 12-installment plan', 'installment', 10, 20, 12, 'quarterly', 10],
    ['Construction milestone plan', 'milestone', 10, 20, 0, 'monthly', 0],
    ['One-time full payment', 'full_payment', 10, 0, 1, 'monthly', 0]
  ]
  for (const [name, plan_type, bp, dp, n, freq, balloon] of plans) await insertRow(q, ctx, 'payment_plans', { name, plan_type, booking_pct: bp, down_payment_pct: dp, installment_count: n, frequency: freq, balloon_pct: balloon, down_payment_days: 30, late_fee_pct: 2, grace_days: 7, is_active: true })
  const { saveEntityInTx } = await import('../core/entity-service')
  await saveEntityInTx(q, ctx, { entity: 'bank_accounts', data: { name: 'Cash in hand', type: 'cash', is_active: true } })
  await createFiscalYear(q, ctx, fyStart)
  const cats = ['Cement', 'Steel / rod', 'Sand', 'Stone chips', 'Bricks', 'Electrical', 'Plumbing & sanitary', 'Tiles & finishing', 'Paint', 'Doors & windows', 'Hardware', 'Fuel & lubricants']
  for (const c of cats) await insertRow(q, ctx, 'item_categories', { name: c, code: c.slice(0, 3).toUpperCase() })
  await insertRow(q, ctx, 'departments', { name: 'Management', code: 'MGT' })
  await insertRow(q, ctx, 'departments', { name: 'Accounts & Finance', code: 'ACC' })
  await insertRow(q, ctx, 'departments', { name: 'Sales & Marketing', code: 'SAL' })
  await insertRow(q, ctx, 'departments', { name: 'Engineering & Construction', code: 'ENG' })
  await insertRow(q, ctx, 'departments', { name: 'Procurement & Store', code: 'PRC' })
  await insertRow(q, ctx, 'departments', { name: 'HR & Admin', code: 'HRA' })
}

export async function runSetup(p: ApiParams<'setup.run'>): Promise<{ companyId: string }> {
  const problem = passwordProblem(p.admin.password)
  if (problem) throw E.validation(problem)
  if (!/^[a-z0-9._-]{3,32}$/i.test(p.admin.username)) throw E.validation('Username: 3–32 letters, digits, dot, dash or underscore.')
  const existing = await db().db.selectFrom('users').select(['id']).where('deleted_at', 'is', null).executeTakeFirst()
  if (existing) throw E.rule('Setup has already been completed.')
  const companyId = newId()
  await db()
    .db.transaction()
    .execute(async (q) => {
      const ctx = systemCtx(companyId)
      await insertRow(q, ctx, 'companies', { id: companyId, ...p.company, is_active: true })
      const roles = await seedRoles(q, ctx)
      await insertRow(q, ctx, 'users', {
        username: p.admin.username.trim().toLowerCase(),
        full_name: p.admin.full_name,
        role_id: roles.owner,
        password_hash: await hashPassword(p.admin.password),
        language: p.language,
        is_active: true,
        failed_attempts: 0
      })
      await seedCompanyDefaults(q, ctx, p.fiscalYearStart || todayISO())
      await setSettings(q, ctx, { 'company.name': p.company.name })
      await setMeta('setup_done', new Date().toISOString(), q)
    })
  return { companyId }
}
