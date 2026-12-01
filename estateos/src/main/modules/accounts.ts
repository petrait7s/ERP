/** Manual vouchers, cash/bank accounts, loans, fixed assets, inter-project transfers, opening balances, HR & payroll. */
import type { Row } from '@shared/ipc'
import { monthlyDepreciation, absenceDeduction } from '@shared/tax'
import { percentOf, formatMoney } from '@shared/money'
import { todayISO, addMonths, daysBetween, addDays, parseISODate } from '@shared/bd'
import { E } from '../core/errors'
import { findById, findWhere, insertRow, mustFind, patchRow, hardDeleteWhere, type Q } from '../core/repo'
import type { Ctx } from '../core/context'
import { registerHooks } from '../core/entity-service'
import { assertApprovedIfRequired } from '../core/approvals'
import { audit } from '../core/audit'
import { postVoucher, reverseVoucher, bankLedger, createSubAccount, accountId, assertPeriodOpen } from './ledger'

const FA_KEY: Record<string, string> = { land: 'fa_building', building: 'fa_building', vehicle: 'fa_vehicle', machinery: 'fa_machinery', furniture: 'fa_furniture', computer: 'fa_computer', office_equipment: 'fa_computer', other: 'fa_machinery' }

export function registerAccounts(): void {
  registerHooks('accounts', {
    async beforeSave(q, ctx, d, _l, existing) {
      if (existing?.is_system && (existing.type !== d.type || existing.system_key !== d.system_key)) throw E.locked('System accounts keep their type.')
      if (d.parent_id) {
        const p = await findById(q, ctx, 'accounts', d.parent_id)
        if (p && p.type !== d.type) throw E.validation('An account must have the same type as its parent group.')
      }
    },
    async beforeDelete(q, ctx, row) {
      if (row.is_system) throw E.locked('System accounts cannot be deleted.')
      const used = await q.selectFrom('voucher_lines').select(['id']).where('account_id', '=', row.id).executeTakeFirst()
      if (used) throw E.rule('This account has ledger entries.')
      void ctx
    }
  })

  registerHooks('vouchers', {
    async beforeSave(q, ctx, d, lines) {
      const ls = lines.lines ?? []
      let dr = 0
      let cr = 0
      for (const l of ls) {
        l.debit = Number(l.debit) || 0
        l.credit = Number(l.credit) || 0
        if (l.debit && l.credit) throw E.validation('A line cannot have both debit and credit.')
        dr += l.debit
        cr += l.credit
        l.date = d.date
        l.status = 'draft'
        l.project_id ??= d.project_id
      }
      d.total = dr
      if (ls.length && dr !== cr) throw E.validation(`Debit ${formatMoney(dr)} and credit ${formatMoney(cr)} must be equal.`)
      if (d.date) await assertPeriodOpen(q, ctx, d.date)
    },
    actions: {
      async post(q, ctx, row) {
        await assertApprovedIfRequired(q, ctx, 'vouchers', row)
        const lines = await findWhere(q, ctx, 'voucher_lines', { voucher_id: row.id })
        if (lines.length < 2) throw E.rule('A voucher needs at least two lines.')
        await postVoucher(q, ctx, { voucherId: row.id, date: row.date, type: row.type, narration: row.narration, project_id: row.project_id, lines: lines.map((l) => ({ ...l, account_id: l.account_id })) })
        if (row.auto_reverse_date) {
          // accrual: schedule reversal as a draft voucher on the reverse date
          const rev = await insertRow(q, ctx, 'vouchers', { code: `${row.code}-R`, date: row.auto_reverse_date, type: row.type, narration: `Auto-reversal of ${row.code}: ${row.narration}`, project_id: row.project_id, status: 'draft', reversal_of: row.id, total: row.total })
          for (const l of lines) await insertRow(q, ctx, 'voucher_lines', { voucher_id: rev.id, account_id: l.account_id, debit: l.credit, credit: l.debit, project_id: l.project_id, party_type: l.party_type, party_id: l.party_id, memo: l.memo, date: row.auto_reverse_date, status: 'draft' })
        }
        await audit(q, ctx, 'post', 'vouchers', row.id, `Posted voucher ${row.code} — ${formatMoney(Number(row.total))}`)
        return { message: 'Voucher posted.' }
      },
      async reverse(q, ctx, row) {
        await reverseVoucher(q, ctx, row.id, todayISO())
        return { message: 'Reversing voucher created.' }
      }
    }
  })

  registerHooks('bank_accounts', {
    async afterSave(q, ctx, row) {
      if (row.account_id) {
        const a = await findById(q, ctx, 'accounts', row.account_id)
        if (a && a.name !== row.name && !a.is_system) await patchRow(q, ctx, 'accounts', a.id, { name: row.name })
        return
      }
      let accId: string
      if (row.type === 'cash') accId = await accountId(q, ctx, 'cash')
      else if (row.type === 'cheque_in_hand') accId = await accountId(q, ctx, 'cheque_in_hand')
      else if (row.type === 'mfs') accId = await createSubAccount(q, ctx, 'mfs_group', row.name, 'mfs')
      else accId = await createSubAccount(q, ctx, 'bank_group', row.name, 'bank')
      await patchRow(q, ctx, 'bank_accounts', row.id, { account_id: accId })
    }
  })

  registerHooks('loans', {
    async afterSave(q, ctx, row) {
      if (!row.account_id) {
        const acc = await createSubAccount(q, ctx, 'loan_group', `${row.lender} loan ${row.code}`, 'loan', 'liability')
        await patchRow(q, ctx, 'loans', row.id, { account_id: acc })
      }
    }
  })

  registerHooks('loan_transactions', {
    actions: {
      async post(q, ctx, row) {
        const loan = await mustFind(q, ctx, 'loans', row.loan_id)
        const bank = await bankLedger(q, ctx, row.bank_account_id)
        const amt = Number(row.amount)
        const map: Record<string, any[]> = {
          disbursement: [{ account_id: bank, debit: amt }, { account_id: loan.account_id, credit: amt }],
          principal_repayment: [{ account_id: loan.account_id, debit: amt }, { account_id: bank, credit: amt }],
          interest: [{ account: 'interest_expense', debit: amt }, { account_id: bank, credit: amt }],
          charge: [{ account: 'bank_charges', debit: amt }, { account_id: bank, credit: amt }]
        }
        const vid = await postVoucher(q, ctx, { date: row.date, type: row.kind === 'disbursement' ? 'receipt' : 'payment', narration: `Loan ${loan.code} — ${String(row.kind).replace(/_/g, ' ')}`, project_id: loan.project_id, source_entity: 'loan_transactions', source_id: row.id, lines: map[row.kind] })
        const delta = row.kind === 'disbursement' ? amt : row.kind === 'principal_repayment' ? -amt : 0
        await patchRow(q, ctx, 'loans', loan.id, { outstanding: Number(loan.outstanding || 0) + delta, status: Number(loan.outstanding || 0) + delta <= 0 && row.kind === 'principal_repayment' ? 'closed' : 'active' })
        await patchRow(q, ctx, 'loan_transactions', row.id, { status: 'posted', voucher_id: vid })
        return { message: 'Loan transaction posted.' }
      }
    }
  })

  registerHooks('fixed_assets', {
    async beforeSave(_q, _ctx, d) {
      d.accumulated_dep ??= 0
      d.book_value = Number(d.cost || 0) - Number(d.accumulated_dep || 0)
    }
  })

  registerHooks('inter_project_transfers', {
    async beforeSave(_q, _ctx, d) {
      if (d.from_project_id === d.to_project_id) throw E.validation('Choose two different projects.')
    },
    actions: {
      async post(q, ctx, row) {
        const vid = await postVoucher(q, ctx, {
          date: row.date,
          type: 'journal',
          narration: `Inter-project fund transfer ${row.code}${row.narration ? ': ' + row.narration : ''}`,
          source_entity: 'inter_project_transfers',
          source_id: row.id,
          lines: [
            { account: 'inter_project', debit: Number(row.amount), project_id: row.from_project_id, memo: 'Receivable from receiving project' },
            { account: 'inter_project', credit: Number(row.amount), project_id: row.to_project_id, memo: 'Payable to lending project' }
          ]
        })
        await patchRow(q, ctx, 'inter_project_transfers', row.id, { status: 'posted', voucher_id: vid })
        return { message: 'Transfer posted.' }
      }
    }
  })

  // ---------------- HR
  registerHooks('employees', {
    async beforeSave(_q, _ctx, d) {
      d.gross = ['basic', 'house_rent', 'medical', 'conveyance', 'other_allowance'].reduce((s, k) => s + (Number(d[k]) || 0), 0)
    }
  })

  registerHooks('leaves', {
    async beforeSave(_q, _ctx, d) {
      const n = daysBetween(d.from_date, d.to_date) + 1
      if (n <= 0) throw E.validation('Leave end date is before the start date.')
      d.days = n
    },
    actions: {
      async approve_leave(q, ctx, row) {
        await patchRow(q, ctx, 'leaves', row.id, { status: 'approved' })
        for (let d = row.from_date; d <= row.to_date; d = addDays(d, 1)) {
          const ex = (await findWhere(q, ctx, 'hr_attendance', { employee_id: row.employee_id, date: d }))[0]
          if (ex) await patchRow(q, ctx, 'hr_attendance', ex.id, { status: 'leave' })
          else await insertRow(q, ctx, 'hr_attendance', { employee_id: row.employee_id, date: d, status: 'leave', notes: `${row.type} leave` })
        }
        return { message: 'Leave approved and attendance updated.' }
      },
      async reject_leave(q, ctx, row) {
        await patchRow(q, ctx, 'leaves', row.id, { status: 'rejected' })
        return { message: 'Leave rejected.' }
      }
    }
  })

  registerHooks('employee_loans', {
    async beforeSave(_q, _ctx, d, _l, existing) {
      d.recovered ??= 0
      if (existing?.voucher_id && Number(existing.amount) !== Number(d.amount)) throw E.locked('Already paid out; amount cannot change.')
    },
    async afterSave(q, ctx, row) {
      if (row.voucher_id) return
      const emp = await mustFind(q, ctx, 'employees', row.employee_id)
      const vid = await postVoucher(q, ctx, { date: row.date, type: 'payment', narration: `Salary ${row.kind} to ${emp.name}`, source_entity: 'employee_loans', source_id: row.id, lines: [{ account: 'employee_advance', debit: Number(row.amount), party_type: 'employee', party_id: emp.id }, { account_id: await bankLedger(q, ctx, row.bank_account_id), credit: Number(row.amount) }] })
      await patchRow(q, ctx, 'employee_loans', row.id, { voucher_id: vid })
    }
  })

  registerHooks('payroll_runs', {
    async beforeSave(_q, _ctx, d, lines) {
      if (!/^\d{4}-\d{2}$/.test(d.month ?? '')) throw E.validation('Month must be in YYYY-MM format.', { month: 'YYYY-MM' })
      for (const l of lines.lines ?? []) l.net = (Number(l.gross) || 0) - (Number(l.absent_deduction) || 0) - (Number(l.advance_deduction) || 0) - (Number(l.pf) || 0) - (Number(l.tax) || 0) - (Number(l.other_deduction) || 0)
      d.total_gross = (lines.lines ?? []).reduce((s, l) => s + (Number(l.gross) || 0), 0)
      d.total_net = (lines.lines ?? []).reduce((s, l) => s + (Number(l.net) || 0), 0)
      d.total_deduction = d.total_gross - d.total_net
    },
    actions: {
      async process(q, ctx, row) {
        const start = `${row.month}-01`
        const end = addDays(addMonths(start, 1), -1)
        const emps = (await findWhere(q, ctx, 'employees', { status: 'active' })).filter((e) => !e.join_date || e.join_date <= end)
        await hardDeleteWhere(q, ctx, 'payslips', { payroll_run_id: row.id })
        const wd = Number(row.working_days) || 26
        let gross = 0
        let net = 0
        for (const e of emps) {
          const att = (await q.selectFrom('hr_attendance').select(['status']).where('company_id', '=', ctx.companyId).where('deleted_at', 'is', null).where('employee_id', '=', e.id).where('date', '>=', start).where('date', '<=', end).execute()) as Row[]
          const absent = att.filter((a) => a.status === 'absent').length + att.filter((a) => a.status === 'half_day').length * 0.5
          const g = Number(e.gross || 0)
          const absentDed = absenceDeduction(g, wd, absent)
          const loans = (await findWhere(q, ctx, 'employee_loans', { employee_id: e.id, status: 'active' })).filter((l) => Number(l.amount) - Number(l.recovered || 0) > 0)
          const adv = loans.reduce((s, l) => s + Math.min(Number(l.monthly_deduction || l.amount) || 0, Number(l.amount) - Number(l.recovered || 0)), 0)
          const pf = percentOf(Number(e.basic || 0), Number(e.pf_pct || 0))
          const tax = Number(e.tax_monthly || 0)
          const n = g - absentDed - adv - pf - tax
          gross += g
          net += n
          await insertRow(q, ctx, 'payslips', { payroll_run_id: row.id, employee_id: e.id, present_days: wd - absent, gross: g, absent_deduction: absentDed, advance_deduction: adv, pf, tax, other_deduction: 0, net: n })
        }
        await patchRow(q, ctx, 'payroll_runs', row.id, { status: 'processed', total_gross: gross, total_net: net, total_deduction: gross - net })
        return { message: `Payroll processed for ${emps.length} employees. Net ${formatMoney(net)}.` }
      },
      async post(q, ctx, row) {
        const slips = await findWhere(q, ctx, 'payslips', { payroll_run_id: row.id })
        if (!slips.length) throw E.rule('Process the payroll first.')
        const sum = (k: string) => slips.reduce((s, p) => s + (Number(p[k]) || 0), 0)
        const gross = sum('gross') - sum('absent_deduction')
        const date = addDays(addMonths(`${row.month}-01`, 1), -1)
        const lines: any[] = [{ account: 'salary_expense', debit: gross }]
        if (sum('advance_deduction')) lines.push({ account: 'employee_advance', credit: sum('advance_deduction') })
        if (sum('pf')) lines.push({ account: 'pf_payable', credit: sum('pf') })
        if (sum('tax')) lines.push({ account: 'ait_payable', credit: sum('tax'), memo: 'Tax deducted from salary' })
        if (sum('other_deduction')) lines.push({ account: 'other_income', credit: sum('other_deduction') })
        lines.push({ account_id: await bankLedger(q, ctx, row.bank_account_id), credit: sum('net') })
        const vid = await postVoucher(q, ctx, { date, type: 'payment', narration: `Salaries for ${row.month}`, source_entity: 'payroll_runs', source_id: row.id, lines })
        for (const p of slips) {
          let left = Number(p.advance_deduction || 0)
          for (const l of await findWhere(q, ctx, 'employee_loans', { employee_id: p.employee_id, status: 'active' }, { field: 'date' })) {
            if (left <= 0) break
            const out = Number(l.amount) - Number(l.recovered || 0)
            const take = Math.min(out, left)
            left -= take
            const rec = Number(l.recovered || 0) + take
            await patchRow(q, ctx, 'employee_loans', l.id, { recovered: rec, status: rec >= Number(l.amount) ? 'closed' : 'active' })
          }
        }
        await patchRow(q, ctx, 'payroll_runs', row.id, { status: 'posted', voucher_id: vid })
        await audit(q, ctx, 'post', 'payroll_runs', row.id, `Payroll ${row.month} posted`)
        return { message: 'Payroll posted to the ledger.' }
      }
    }
  })
}

/** Post one depreciation journal for all active assets up to a date (monthly). */
export async function runDepreciation(q: Q, ctx: Ctx, upTo: string): Promise<{ voucherId: string | null; assets: number }> {
  const assets = await findWhere(q, ctx, 'fixed_assets', { status: 'active' })
  const byKey = new Map<string, number>()
  let total = 0
  let n = 0
  for (const a of assets) {
    if (a.category === 'land') continue
    let last = a.last_dep_date ?? addDays(a.purchase_date, -1)
    let dep = 0
    let acc = Number(a.accumulated_dep || 0)
    while (addMonths(last, 1) <= upTo) {
      const m = monthlyDepreciation({ ...a, accumulated_dep: acc } as any)
      if (m <= 0) break
      dep += m
      acc += m
      last = addMonths(last, 1)
    }
    if (dep <= 0) continue
    n++
    total += dep
    byKey.set(FA_KEY[a.category] ?? 'fa_machinery', (byKey.get(FA_KEY[a.category]) ?? 0) + dep)
    await patchRow(q, ctx, 'fixed_assets', a.id, { accumulated_dep: acc, book_value: Number(a.cost) - acc, last_dep_date: last })
  }
  if (!total) return { voucherId: null, assets: 0 }
  const vid = await postVoucher(q, ctx, { date: upTo, type: 'journal', narration: `Depreciation up to ${upTo}`, source_entity: 'fixed_assets', lines: [{ account: 'depreciation', debit: total }, { account: 'acc_dep', credit: total }] })
  return { voucherId: vid, assets: n }
}

/** Opening balances: one 'opening' voucher; the difference goes to opening balance equity. */
export async function postOpening(q: Q, ctx: Ctx, date: string, lines: { account_id: string; amount: number }[]): Promise<string> {
  const ex = await findWhere(q, ctx, 'vouchers', { type: 'opening', status: 'posted', source_entity: 'opening' })
  for (const v of ex) await reverseVoucher(q, ctx, v.id, date, 'Replaced opening balances')
  const vl: any[] = []
  let net = 0
  for (const l of lines) {
    if (!l.amount) continue
    net += l.amount
    vl.push(l.amount > 0 ? { account_id: l.account_id, debit: l.amount } : { account_id: l.account_id, credit: -l.amount })
    await patchRow(q, ctx, 'accounts', l.account_id, { opening_balance: l.amount })
  }
  if (net !== 0) vl.push(net > 0 ? { account: 'opening_equity', credit: net } : { account: 'opening_equity', debit: -net })
  if (!vl.length) throw E.validation('Enter at least one opening balance.')
  return postVoucher(q, ctx, { date, type: 'opening', narration: `Opening balances as on ${date}`, source_entity: 'opening', lines: vl })
}

export async function createFiscalYear(q: Q, ctx: Ctx, startDate: string): Promise<string> {
  const s = parseISODate(startDate)
  const end = addDays(addMonths(startDate, 12), -1)
  const name = `${s.getFullYear()}-${String((s.getFullYear() + 1) % 100).padStart(2, '0')}`
  const ex = await findWhere(q, ctx, 'fiscal_years', { start_date: startDate })
  if (ex.length) return ex[0].id
  const fy = await insertRow(q, ctx, 'fiscal_years', { name, start_date: startDate, end_date: end, is_closed: false })
  for (let i = 0; i < 12; i++) {
    const ps = addMonths(startDate, i)
    const pe = addDays(addMonths(startDate, i + 1), -1)
    const d = parseISODate(ps)
    await insertRow(q, ctx, 'fiscal_periods', { fiscal_year_id: fy.id, name: `${d.toLocaleString('en', { month: 'short' })} ${d.getFullYear()}`, start_date: ps, end_date: pe, is_locked: false })
  }
  return fy.id
}

/** Close year: lock all periods and transfer P&L to retained earnings. */
export async function closeFiscalYear(q: Q, ctx: Ctx, fyId: string): Promise<void> {
  const fy = await mustFind(q, ctx, 'fiscal_years', fyId)
  if (fy.is_closed) throw E.rule('This financial year is already closed.')
  const rows = (await q
    .selectFrom('voucher_lines as l')
    .innerJoin('accounts as a', 'a.id', 'l.account_id')
    .select((eb: any) => ['a.id', 'a.type', eb.fn.sum('l.debit').as('d'), eb.fn.sum('l.credit').as('c')])
    .where('l.company_id', '=', ctx.companyId)
    .where('l.deleted_at', 'is', null)
    .where('l.date', '>=', fy.start_date)
    .where('l.date', '<=', fy.end_date)
    .where('a.type', 'in', ['income', 'expense'])
    .groupBy(['a.id', 'a.type'])
    .execute()) as Row[]
  const lines: any[] = []
  let profit = 0
  for (const r of rows) {
    const bal = Number(r.d) - Number(r.c)
    if (!bal) continue
    profit -= bal
    lines.push(bal > 0 ? { account_id: r.id, credit: bal } : { account_id: r.id, debit: -bal })
  }
  if (lines.length) {
    lines.push(profit > 0 ? { account: 'retained_earnings', credit: profit } : { account: 'retained_earnings', debit: -profit })
    await postVoucher(q, ctx, { date: fy.end_date, type: 'journal', narration: `Year-end closing ${fy.name}`, source_entity: 'fiscal_years', source_id: fy.id, lines })
  }
  await q.updateTable('fiscal_periods').set({ is_locked: 1 }).where('fiscal_year_id', '=', fy.id).execute()
  await patchRow(q, ctx, 'fiscal_years', fy.id, { is_closed: true })
  await audit(q, ctx, 'close', 'fiscal_years', fy.id, `Closed financial year ${fy.name}; profit ${formatMoney(profit)} to retained earnings`)
}
