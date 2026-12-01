/**
 * Double-entry posting engine. Every financial document posts through postVoucher() inside its transaction,
 * so documents and ledger can never disagree. Reversal creates a mirror voucher (no deletes).
 */
import type { Row } from '@shared/ipc'
import { E } from '../core/errors'
import { findOne, findWhere, insertRow, newId, patchRow, mustFind, type Q } from '../core/repo'
import { nextNumber } from '../core/series'
import { nowIso, type Ctx } from '../core/context'
import { audit } from '../core/audit'

/** Bangladesh-friendly default chart of accounts. [code, name, name_bn, type, subtype, systemKey?, parentCode?, isGroup?] */
export const DEFAULT_COA: [string, string, string, string, string, string | null, string | null, boolean?][] = [
  ['1000', 'Assets', 'সম্পদ', 'asset', 'other', null, null, true],
  ['1100', 'Current assets', 'চলতি সম্পদ', 'asset', 'other', null, '1000', true],
  ['1110', 'Cash in hand', 'হাতে নগদ', 'asset', 'cash', 'cash', '1100'],
  ['1120', 'Bank accounts', 'ব্যাংক হিসাব', 'asset', 'bank', 'bank_group', '1100', true],
  ['1130', 'Mobile wallets (bKash/Nagad/Rocket)', 'মোবাইল ওয়ালেট', 'asset', 'mfs', 'mfs_group', '1100', true],
  ['1140', 'Cheques in hand (undeposited)', 'হাতে থাকা চেক', 'asset', 'cash', 'cheque_in_hand', '1100'],
  ['1150', 'Receivable from customers', 'গ্রাহকের কাছে পাওনা', 'asset', 'receivable', 'ar_customers', '1100'],
  ['1160', 'Advance to contractors', 'ঠিকাদারকে অগ্রিম', 'asset', 'advance', 'contractor_advance', '1100'],
  ['1165', 'Advance to landowners (signing money)', 'জমির মালিককে অগ্রিম (সাইনিং মানি)', 'asset', 'advance', 'landowner_advance', '1100'],
  ['1166', 'Security deposit with landowners', 'জমির মালিকের কাছে জামানত', 'asset', 'advance', 'landowner_security', '1100'],
  ['1170', 'Advances & deposits – others', 'অন্যান্য অগ্রিম ও জামানত', 'asset', 'advance', 'advance_other', '1100'],
  ['1175', 'Employee advances & loans', 'কর্মচারী অগ্রিম ও ঋণ', 'asset', 'advance', 'employee_advance', '1100'],
  ['1176', 'Labour advances', 'শ্রমিক অগ্রিম', 'asset', 'advance', 'labor_advance', '1100'],
  ['1180', 'Inventory – construction materials', 'মজুদ – নির্মাণ সামগ্রী', 'asset', 'inventory', 'inventory', '1100'],
  ['1190', 'Advance income tax (AIT paid)', 'অগ্রিম আয়কর', 'asset', 'tax', 'ait_receivable', '1100'],
  ['1200', 'Construction work in progress', 'চলমান নির্মাণ কাজ', 'asset', 'wip', null, '1000', true],
  ['1210', 'WIP – materials', 'চলমান কাজ – মালামাল', 'asset', 'wip', 'wip_material', '1200'],
  ['1220', 'WIP – contractor works', 'চলমান কাজ – ঠিকাদারি', 'asset', 'wip', 'wip_contract', '1200'],
  ['1230', 'WIP – site labour', 'চলমান কাজ – শ্রম', 'asset', 'wip', 'wip_labor', '1200'],
  ['1240', 'WIP – land & landowner cost', 'চলমান কাজ – জমি', 'asset', 'wip', 'wip_land', '1200'],
  ['1250', 'WIP – permits, design & overheads', 'চলমান কাজ – অনুমোদন ও ওভারহেড', 'asset', 'wip', 'wip_overhead', '1200'],
  ['1500', 'Fixed assets', 'স্থায়ী সম্পদ', 'asset', 'fixed_asset', null, '1000', true],
  ['1510', 'Land & buildings', 'জমি ও ভবন', 'asset', 'fixed_asset', 'fa_building', '1500'],
  ['1520', 'Vehicles', 'যানবাহন', 'asset', 'fixed_asset', 'fa_vehicle', '1500'],
  ['1530', 'Machinery & equipment', 'যন্ত্রপাতি', 'asset', 'fixed_asset', 'fa_machinery', '1500'],
  ['1540', 'Furniture & fixtures', 'আসবাবপত্র', 'asset', 'fixed_asset', 'fa_furniture', '1500'],
  ['1550', 'Computers & office equipment', 'কম্পিউটার ও অফিস সরঞ্জাম', 'asset', 'fixed_asset', 'fa_computer', '1500'],
  ['1590', 'Accumulated depreciation', 'পুঞ্জীভূত অবচয়', 'asset', 'accumulated_depreciation', 'acc_dep', '1500'],
  ['2000', 'Liabilities', 'দায়', 'liability', 'other', null, null, true],
  ['2100', 'Current liabilities', 'চলতি দায়', 'liability', 'other', null, '2000', true],
  ['2110', 'Payable to vendors', 'সরবরাহকারীর পাওনা', 'liability', 'payable', 'ap_vendors', '2100'],
  ['2115', 'Goods received not invoiced', 'বিলবিহীন প্রাপ্ত মাল', 'liability', 'payable', 'grni', '2100'],
  ['2120', 'Payable to contractors', 'ঠিকাদারের পাওনা', 'liability', 'payable', 'ap_contractors', '2100'],
  ['2125', 'Retention money payable', 'রিটেনশন মানি', 'liability', 'payable', 'retention_payable', '2100'],
  ['2130', 'Payable to landowners', 'জমির মালিকের পাওনা', 'liability', 'payable', 'ap_landowners', '2100'],
  ['2140', 'Advance from customers (flat sales)', 'গ্রাহকের অগ্রিম (ফ্ল্যাট বিক্রয়)', 'liability', 'advance', 'customer_advance', '2100'],
  ['2150', 'VAT payable (incl. VDS)', 'প্রদেয় ভ্যাট', 'liability', 'tax', 'vat_payable', '2100'],
  ['2155', 'AIT / TDS payable', 'প্রদেয় উৎসে কর', 'liability', 'tax', 'ait_payable', '2100'],
  ['2160', 'Salary payable', 'প্রদেয় বেতন', 'liability', 'payable', 'salary_payable', '2100'],
  ['2165', 'Provident fund payable', 'প্রদেয় প্রভিডেন্ট ফান্ড', 'liability', 'payable', 'pf_payable', '2100'],
  ['2170', 'Refund payable to customers', 'গ্রাহকের ফেরতযোগ্য অর্থ', 'liability', 'payable', 'refund_payable', '2100'],
  ['2175', 'Registration costs collected', 'রেজিস্ট্রেশন বাবদ সংগৃহীত', 'liability', 'payable', 'registration_collected', '2100'],
  ['2180', 'Inter-project clearing', 'আন্তঃপ্রকল্প ক্লিয়ারিং', 'liability', 'other', 'inter_project', '2100'],
  ['2190', 'Accrued expenses & other payables', 'বকেয়া খরচ ও অন্যান্য দায়', 'liability', 'payable', 'accrued', '2100'],
  ['2500', 'Long-term loans', 'দীর্ঘমেয়াদি ঋণ', 'liability', 'loan', 'loan_group', '2000', true],
  ['3000', 'Equity', 'মালিকানা স্বত্ব', 'equity', 'other', null, null, true],
  ['3100', 'Share capital', 'শেয়ার মূলধন', 'equity', 'capital', 'capital', '3000'],
  ['3200', 'Retained earnings', 'সংরক্ষিত আয়', 'equity', 'retained_earnings', 'retained_earnings', '3000'],
  ['3300', 'Opening balance equity', 'প্রারম্ভিক জের সমন্বয়', 'equity', 'capital', 'opening_equity', '3000'],
  ['4000', 'Income', 'আয়', 'income', 'other', null, null, true],
  ['4100', 'Sales revenue – flats & spaces', 'বিক্রয় আয় – ফ্ল্যাট ও স্পেস', 'income', 'sales', 'sales_revenue', '4000'],
  ['4200', 'Transfer & service fees', 'ট্রান্সফার ও সার্ভিস ফি', 'income', 'other_income', 'fee_income', '4000'],
  ['4300', 'Late payment fees', 'বিলম্ব ফি আয়', 'income', 'other_income', 'late_fee_income', '4000'],
  ['4400', 'Cancellation deductions', 'বাতিলকরণ কর্তন আয়', 'income', 'other_income', 'cancellation_income', '4000'],
  ['4500', 'Interest income', 'সুদ আয়', 'income', 'other_income', 'interest_income', '4000'],
  ['4900', 'Other income', 'অন্যান্য আয়', 'income', 'other_income', 'other_income', '4000'],
  ['5000', 'Expenses', 'ব্যয়', 'expense', 'other', null, null, true],
  ['5100', 'Cost of flats sold', 'বিক্রিত ফ্ল্যাটের খরচ', 'expense', 'cost_of_sales', 'cost_of_sales', '5000'],
  ['5300', 'Salaries & allowances', 'বেতন ও ভাতা', 'expense', 'payroll', 'salary_expense', '5000'],
  ['5400', 'Office rent', 'অফিস ভাড়া', 'expense', 'admin_expense', 'office_rent', '5000'],
  ['5410', 'Utilities (electricity, water, internet)', 'ইউটিলিটি', 'expense', 'admin_expense', 'utilities', '5000'],
  ['5420', 'Marketing & advertisement', 'বিপণন ও বিজ্ঞাপন', 'expense', 'selling_expense', 'marketing', '5000'],
  ['5430', 'Sales commission', 'বিক্রয় কমিশন', 'expense', 'selling_expense', 'sales_commission', '5000'],
  ['5440', 'Printing & stationery', 'মুদ্রণ ও স্টেশনারি', 'expense', 'admin_expense', 'stationery', '5000'],
  ['5450', 'Travel & conveyance', 'যাতায়াত', 'expense', 'admin_expense', 'travel', '5000'],
  ['5460', 'Repairs & maintenance', 'মেরামত ও রক্ষণাবেক্ষণ', 'expense', 'admin_expense', 'repairs', '5000'],
  ['5470', 'Fuel & equipment running', 'জ্বালানি ও যন্ত্র চালনা', 'expense', 'admin_expense', 'equipment_expense', '5000'],
  ['5480', 'Material wastage & stock loss', 'মালামাল অপচয়', 'expense', 'admin_expense', 'wastage', '5000'],
  ['5490', 'Entertainment', 'আপ্যায়ন', 'expense', 'admin_expense', 'entertainment', '5000'],
  ['5500', 'Depreciation', 'অবচয়', 'expense', 'depreciation', 'depreciation', '5000'],
  ['5600', 'Bank charges', 'ব্যাংক চার্জ', 'expense', 'finance_cost', 'bank_charges', '5000'],
  ['5610', 'Interest on loans', 'ঋণের সুদ', 'expense', 'finance_cost', 'interest_expense', '5000'],
  ['5900', 'Miscellaneous expenses', 'বিবিধ খরচ', 'expense', 'admin_expense', 'misc_expense', '5000']
]

export async function seedChartOfAccounts(q: Q, ctx: Ctx): Promise<void> {
  const byCode = new Map<string, string>()
  for (const [code, name, name_bn, type, subtype, key, parent, isGroup] of DEFAULT_COA) {
    const id = newId()
    byCode.set(code, id)
    await insertRow(q, ctx, 'accounts', {
      id,
      code,
      name,
      name_bn,
      type,
      subtype,
      system_key: key,
      parent_id: parent ? byCode.get(parent) : null,
      is_group: !!isGroup,
      is_system: true,
      is_active: true,
      opening_balance: 0
    })
  }
}

const keyCache = new Map<string, string>()

export function clearLedgerCache(): void {
  keyCache.clear()
}

export async function accountId(q: Q, ctx: Ctx, key: string): Promise<string> {
  const ck = `${ctx.companyId}:${key}`
  const hit = keyCache.get(ck)
  if (hit) return hit
  const a = await findOne(q, ctx, 'accounts', { system_key: key })
  if (!a) throw E.rule(`System account "${key}" is missing from the chart of accounts.`)
  keyCache.set(ck, a.id)
  return a.id
}

/** Create a child ledger account under a system group (bank/MFS/loan accounts). */
export async function createSubAccount(q: Q, ctx: Ctx, groupKey: string, name: string, subtype: string, type = 'asset'): Promise<string> {
  const parentId = await accountId(q, ctx, groupKey)
  const parent = await mustFind(q, ctx, 'accounts', parentId)
  const siblings = await findWhere(q, ctx, 'accounts', { parent_id: parentId })
  const base = Number(parent.code)
  let n = base + 1
  const used = new Set(siblings.map((s) => Number(s.code)))
  while (used.has(n)) n++
  const id = newId()
  await insertRow(q, ctx, 'accounts', { id, code: String(n), name, type, subtype, parent_id: parentId, is_group: false, is_system: false, is_active: true, opening_balance: 0 })
  return id
}

export async function assertPeriodOpen(q: Q, ctx: Ctx, date: string): Promise<void> {
  const locked = await q
    .selectFrom('fiscal_periods')
    .select(['name'])
    .where('company_id', '=', ctx.companyId)
    .where('deleted_at', 'is', null)
    .where('is_locked', '=', 1)
    .where('start_date', '<=', date)
    .where('end_date', '>=', date)
    .executeTakeFirst()
  if (locked) throw E.locked(`The accounting period ${(locked as Row).name} is locked. Choose a date in an open period.`)
}

export interface PostLine {
  /** System key (e.g. 'cash') or account id via account_id. */
  account?: string
  account_id?: string
  debit?: number
  credit?: number
  project_id?: string | null
  cost_center_id?: string | null
  party_type?: string | null
  party_id?: string | null
  memo?: string | null
}

export interface PostInput {
  date: string
  type: string
  narration: string
  project_id?: string | null
  reference?: string | null
  source_entity?: string
  source_id?: string
  lines: PostLine[]
  /** Use an existing draft voucher instead of creating one. */
  voucherId?: string
}

export async function postVoucher(q: Q, ctx: Ctx, p: PostInput): Promise<string> {
  await assertPeriodOpen(q, ctx, p.date)
  const lines = p.lines.filter((l) => (l.debit ?? 0) !== 0 || (l.credit ?? 0) !== 0)
  for (const l of lines) {
    if (!Number.isSafeInteger(l.debit ?? 0) || !Number.isSafeInteger(l.credit ?? 0)) throw E.validation('Amounts must be whole paisa')
    if ((l.debit ?? 0) < 0 || (l.credit ?? 0) < 0) {
      // normalise negatives to the other side
      const d = l.debit ?? 0
      const c = l.credit ?? 0
      l.debit = Math.max(0, d) + Math.max(0, -c)
      l.credit = Math.max(0, c) + Math.max(0, -d)
    }
  }
  const dr = lines.reduce((s, l) => s + (l.debit ?? 0), 0)
  const cr = lines.reduce((s, l) => s + (l.credit ?? 0), 0)
  if (dr !== cr) throw E.rule(`Voucher is not balanced (debit ${dr / 100} ≠ credit ${cr / 100}).`)
  if (dr === 0) throw E.rule('Voucher has no amount.')
  let voucherId = p.voucherId
  if (voucherId) {
    await patchRow(q, ctx, 'vouchers', voucherId, { status: 'posted', total: dr })
    await q.deleteFrom('voucher_lines').where('voucher_id', '=', voucherId).execute()
  } else {
    const code = await nextNumber(q, ctx, 'vouchers', p.date)
    const v = await insertRow(q, ctx, 'vouchers', {
      code,
      date: p.date,
      type: p.type,
      narration: p.narration.slice(0, 480),
      project_id: p.project_id ?? null,
      reference: p.reference ?? null,
      total: dr,
      status: 'posted',
      source_entity: p.source_entity ?? null,
      source_id: p.source_id ?? null
    })
    voucherId = v.id
  }
  for (const l of lines) {
    const acc = l.account_id ?? (l.account ? await accountId(q, ctx, l.account) : null)
    if (!acc) throw E.rule('Voucher line has no account')
    await insertRow(q, ctx, 'voucher_lines', {
      voucher_id: voucherId,
      account_id: acc,
      debit: l.debit ?? 0,
      credit: l.credit ?? 0,
      project_id: l.project_id ?? p.project_id ?? null,
      cost_center_id: l.cost_center_id ?? null,
      party_type: l.party_type ?? null,
      party_id: l.party_id ?? null,
      memo: l.memo ?? null,
      date: p.date,
      status: 'posted'
    })
  }
  return voucherId!
}

export async function reverseVoucher(q: Q, ctx: Ctx, voucherId: string, date: string, reason = 'Reversal'): Promise<string> {
  const v = await mustFind(q, ctx, 'vouchers', voucherId)
  if (v.status !== 'posted') throw E.rule('Only posted vouchers can be reversed.')
  const lines = await findWhere(q, ctx, 'voucher_lines', { voucher_id: voucherId })
  const rid = await postVoucher(q, ctx, {
    date,
    type: v.type,
    narration: `${reason}: ${v.code} — ${v.narration}`,
    project_id: v.project_id,
    reference: v.code,
    source_entity: v.source_entity,
    source_id: v.source_id,
    lines: lines.map((l) => ({
      account_id: l.account_id,
      debit: l.credit,
      credit: l.debit,
      project_id: l.project_id,
      cost_center_id: l.cost_center_id,
      party_type: l.party_type,
      party_id: l.party_id,
      memo: l.memo
    }))
  })
  await patchRow(q, ctx, 'vouchers', voucherId, { status: 'reversed', reversed_by: rid })
  await patchRow(q, ctx, 'vouchers', rid, { reversal_of: voucherId })
  await audit(q, ctx, 'reverse', 'vouchers', voucherId, `Reversed voucher ${v.code}`)
  return rid
}

/** Ledger account of a cash/bank account record. */
export async function bankLedger(q: Q, ctx: Ctx, bankAccountId: string): Promise<string> {
  const b = await mustFind(q, ctx, 'bank_accounts', bankAccountId)
  if (!b.account_id) throw E.rule(`Cash/bank account "${b.name}" has no ledger account.`)
  return b.account_id
}

/** Debit side for money coming in: undeposited cheques go to "cheques in hand" until cleared. */
export async function receiptDebitAccount(q: Q, ctx: Ctx, method: string, bankAccountId: string): Promise<string> {
  if (method === 'cheque' || method === 'pay_order') return accountId(q, ctx, 'cheque_in_hand')
  return bankLedger(q, ctx, bankAccountId)
}

export async function accountBalance(q: Q, ctx: Ctx, accountIdValue: string, upTo?: string): Promise<number> {
  let qb: any = q
    .selectFrom('voucher_lines')
    .select((eb: any) => [eb.fn.sum('debit').as('d'), eb.fn.sum('credit').as('c')])
    .where('company_id', '=', ctx.companyId)
    .where('deleted_at', 'is', null)
    .where('account_id', '=', accountIdValue)
  if (upTo) qb = qb.where('date', '<=', upTo)
  const r = await qb.executeTakeFirst()
  return Number(r?.d ?? 0) - Number(r?.c ?? 0)
}

export { nowIso }
