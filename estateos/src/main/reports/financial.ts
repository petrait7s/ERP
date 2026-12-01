import type { Row } from '@shared/ipc'
import { todayISO, addMonths } from '@shared/bd'
import { ageBucket } from '@shared/installment'
import { PARTY_ENTITY } from '@shared/schema/accounts'
import { E } from '../core/errors'
import type { Q } from '../core/repo'
import type { Ctx } from '../core/context'
import { base, C, P, result, period, nameMap, monthKey, type ReportDef } from './util'

interface AccRow {
  id: string
  code: string
  name: string
  type: string
  subtype: string
  parent_id: string | null
  is_group: number
  system_key: string | null
}

async function accounts(q: Q, ctx: Ctx): Promise<AccRow[]> {
  return (await base(q, ctx, 'accounts').selectAll().orderBy('code').execute()) as AccRow[]
}

/** Sum of debit/credit per account in a date range (optionally by project). Excludes year-end closing when requested. */
async function balances(q: Q, ctx: Ctx, o: { from?: string; to?: string; project?: string; excludeClosing?: boolean; accountIds?: string[] }): Promise<Map<string, { d: number; c: number }>> {
  let qb = base(q, ctx, 'voucher_lines', 'l')
    .innerJoin('vouchers as v', 'v.id', 'l.voucher_id')
    .select((eb: any) => ['l.account_id', eb.fn.sum('l.debit').as('d'), eb.fn.sum('l.credit').as('c')])
    .where('l.status', '=', 'posted')
    .groupBy('l.account_id')
  if (o.from) qb = qb.where('l.date', '>=', o.from)
  if (o.to) qb = qb.where('l.date', '<=', o.to)
  if (o.project) qb = qb.where('l.project_id', '=', o.project)
  if (o.accountIds) qb = qb.where('l.account_id', 'in', o.accountIds.length ? o.accountIds : ['-'])
  if (o.excludeClosing) qb = qb.where((eb: any) => eb.or([eb('v.source_entity', 'is', null), eb('v.source_entity', '<>', 'fiscal_years')]))
  const rows = (await qb.execute()) as Row[]
  return new Map(rows.map((r) => [r.account_id, { d: Number(r.d || 0), c: Number(r.c || 0) }]))
}

const isDebitNature = (t: string) => t === 'asset' || t === 'expense'

export const financialReports: ReportDef[] = [
  {
    id: 'trial_balance',
    module: 'accounts',
    group: 'Financial statements',
    title: ['Trial balance', 'রেওয়ামিল'],
    params: [P.asOf(), P.project()],
    async run(q, ctx, p) {
      const accs = await accounts(q, ctx)
      const bal = await balances(q, ctx, { to: p.as_of, project: p.project_id })
      const rows = accs
        .filter((a) => !a.is_group)
        .map((a) => {
          const b = bal.get(a.id) ?? { d: 0, c: 0 }
          const net = b.d - b.c
          return { id: a.id, code: a.code, name: a.name, type: a.type, debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 }
        })
        .filter((r) => r.debit || r.credit)
      return result('Trial balance', [C.t('code', 'Code', 80), C.t('name', 'Account', 280), C.t('type', 'Type', 90), C.m('debit', 'Debit'), C.m('credit', 'Credit')], rows, { subtitle: period(p), drill: { entity: 'accounts', idField: 'id' } })
    }
  },
  {
    id: 'general_ledger',
    module: 'accounts',
    group: 'Books',
    title: ['Ledger (account statement)', 'খতিয়ান'],
    params: [P.ref('account_id', 'accounts', 'Account', 'হিসাব', true), P.from(), P.to(), P.project()],
    async run(q, ctx, p) {
      if (!p.account_id) throw E.validation('Choose an account.')
      const acc = (await base(q, ctx, 'accounts').selectAll().where('id', '=', p.account_id).executeTakeFirst()) as Row
      const ob = await balances(q, ctx, { to: addDay(p.from, -1), project: p.project_id, accountIds: [p.account_id] })
      const o = ob.get(p.account_id) ?? { d: 0, c: 0 }
      let running = o.d - o.c
      let qb = base(q, ctx, 'voucher_lines', 'l')
        .innerJoin('vouchers as v', 'v.id', 'l.voucher_id')
        .select(['l.date', 'v.code', 'v.id as voucher_id', 'v.type', 'v.narration', 'l.memo', 'l.debit', 'l.credit', 'l.party_type', 'l.party_id'])
        .where('l.account_id', '=', p.account_id)
        .where('l.status', '=', 'posted')
        .where('l.date', '>=', p.from)
        .where('l.date', '<=', p.to)
        .orderBy('l.date')
        .orderBy('v.code')
      if (p.project_id) qb = qb.where('l.project_id', '=', p.project_id)
      const lines = (await qb.execute()) as Row[]
      const rows: Row[] = [{ date: p.from, code: '', narration: 'Opening balance', debit: 0, credit: 0, balance: running }]
      for (const l of lines) {
        running += Number(l.debit) - Number(l.credit)
        rows.push({ date: l.date, code: l.code, voucher_id: l.voucher_id, type: l.type, narration: l.memo ? `${l.narration} — ${l.memo}` : l.narration, debit: Number(l.debit), credit: Number(l.credit), balance: running })
      }
      return result(`Ledger: ${acc.code} ${acc.name}`, [C.d('date', 'Date'), C.t('code', 'Voucher', 120), C.t('narration', 'Particulars', 340), C.m('debit', 'Debit'), C.m('credit', 'Credit'), C.m('balance', 'Balance', false)], rows, { subtitle: period(p), drill: { entity: 'vouchers', idField: 'voucher_id' } })
    }
  },
  {
    id: 'day_book',
    module: 'accounts',
    group: 'Books',
    title: ['Day book', 'রোজনামচা'],
    params: [P.from(todayISO()), P.to()],
    async run(q, ctx, p) {
      const rows = (await base(q, ctx, 'voucher_lines', 'l')
        .innerJoin('vouchers as v', 'v.id', 'l.voucher_id')
        .innerJoin('accounts as a', 'a.id', 'l.account_id')
        .select(['l.date', 'v.code', 'v.id as voucher_id', 'v.type', 'v.narration', 'a.name as account', 'l.debit', 'l.credit'])
        .where('l.status', '=', 'posted')
        .where('l.date', '>=', p.from)
        .where('l.date', '<=', p.to)
        .orderBy('l.date')
        .orderBy('v.code')
        .execute()) as Row[]
      return result('Day book', [C.d('date', 'Date'), C.t('code', 'Voucher', 120), C.t('type', 'Type', 80), C.t('account', 'Account', 220), C.t('narration', 'Narration', 300), C.m('debit', 'Debit'), C.m('credit', 'Credit')], rows.map((r): Row => ({ ...r, debit: Number(r.debit), credit: Number(r.credit) })), { subtitle: period(p), drill: { entity: 'vouchers', idField: 'voucher_id' } })
    }
  },
  {
    id: 'cash_book',
    module: 'accounts',
    group: 'Books',
    title: ['Cash book', 'নগদান বই'],
    params: [P.from(), P.to()],
    async run(q, ctx, p) {
      const cash = (await base(q, ctx, 'accounts').select(['id']).where('system_key', '=', 'cash').executeTakeFirst()) as Row
      return bookFor(q, ctx, cash.id, p, 'Cash book')
    }
  },
  {
    id: 'bank_book',
    module: 'accounts',
    group: 'Books',
    title: ['Bank book', 'ব্যাংক বই'],
    params: [P.ref('bank_account_id', 'bank_accounts', 'Bank account', 'ব্যাংক হিসাব', true), P.from(), P.to()],
    async run(q, ctx, p) {
      const b = (await base(q, ctx, 'bank_accounts').selectAll().where('id', '=', p.bank_account_id).executeTakeFirst()) as Row
      if (!b) throw E.validation('Choose a bank account.')
      return bookFor(q, ctx, b.account_id, p, `Bank book: ${b.name}`)
    }
  },
  {
    id: 'profit_loss',
    module: 'accounts',
    group: 'Financial statements',
    title: ['Profit & loss', 'লাভ-ক্ষতি হিসাব'],
    params: [P.from(todayISO().slice(0, 4) + '-01-01'), P.to(), P.project()],
    async run(q, ctx, p) {
      const accs = await accounts(q, ctx)
      const bal = await balances(q, ctx, { from: p.from, to: p.to, project: p.project_id, excludeClosing: true })
      const rows: Row[] = []
      let inc = 0
      let exp = 0
      for (const type of ['income', 'expense']) {
        rows.push({ name: type === 'income' ? 'INCOME' : 'EXPENSES', amount: null, _group: true })
        for (const a of accs.filter((x) => x.type === type && !x.is_group)) {
          const b = bal.get(a.id)
          if (!b) continue
          const v = type === 'income' ? b.c - b.d : b.d - b.c
          if (!v) continue
          if (type === 'income') inc += v
          else exp += v
          rows.push({ id: a.id, code: a.code, name: '   ' + a.name, amount: v })
        }
        rows.push({ name: type === 'income' ? 'Total income' : 'Total expenses', amount: type === 'income' ? inc : exp, _group: true })
      }
      rows.push({ name: inc - exp >= 0 ? 'NET PROFIT' : 'NET LOSS', amount: inc - exp, _group: true })
      return { title: 'Profit & loss statement', subtitle: period(p), columns: [C.t('code', 'Code', 80), C.t('name', 'Particulars', 360), { key: 'amount', label: 'Amount', type: 'money', width: 160 }], rows, drill: { entity: 'accounts', idField: 'id' } }
    }
  },
  {
    id: 'balance_sheet',
    module: 'accounts',
    group: 'Financial statements',
    title: ['Balance sheet', 'স্থিতিপত্র'],
    params: [P.asOf()],
    async run(q, ctx, p) {
      const accs = await accounts(q, ctx)
      const bal = await balances(q, ctx, { to: p.as_of })
      const rows: Row[] = []
      let profit = 0
      for (const a of accs) {
        const b = bal.get(a.id)
        if (!b) continue
        if (a.type === 'income') profit += b.c - b.d
        if (a.type === 'expense') profit -= b.d - b.c
      }
      const sections: [string, string][] = [['asset', 'ASSETS'], ['liability', 'LIABILITIES'], ['equity', 'EQUITY']]
      const tot: Record<string, number> = {}
      for (const [type, title] of sections) {
        rows.push({ name: title, amount: null, _group: true })
        let t = 0
        for (const a of accs.filter((x) => x.type === type && !x.is_group)) {
          const b = bal.get(a.id)
          if (!b) continue
          const v = isDebitNature(type) ? b.d - b.c : b.c - b.d
          if (!v) continue
          t += v
          rows.push({ id: a.id, code: a.code, name: '   ' + a.name, amount: v })
        }
        if (type === 'equity') {
          rows.push({ code: '', name: '   Current period profit / (loss)', amount: profit })
          t += profit
        }
        tot[type] = t
        rows.push({ name: `Total ${title.toLowerCase()}`, amount: t, _group: true })
      }
      rows.push({ name: 'LIABILITIES + EQUITY', amount: (tot.liability ?? 0) + (tot.equity ?? 0), _group: true })
      return { title: 'Balance sheet', subtitle: period(p), columns: [C.t('code', 'Code', 80), C.t('name', 'Particulars', 360), { key: 'amount', label: 'Amount', type: 'money', width: 160 }], rows, drill: { entity: 'accounts', idField: 'id' } }
    }
  },
  {
    id: 'cash_flow',
    module: 'accounts',
    group: 'Financial statements',
    title: ['Cash flow statement', 'নগদ প্রবাহ বিবরণী'],
    params: [P.from(), P.to(), P.project()],
    async run(q, ctx, p) {
      const accs = await accounts(q, ctx)
      const cashIds = new Set(accs.filter((a) => ['cash', 'bank', 'mfs'].includes(a.subtype) || a.system_key === 'cheque_in_hand').map((a) => a.id))
      const byId = new Map(accs.map((a) => [a.id, a]))
      let qb = base(q, ctx, 'voucher_lines', 'l').select(['l.voucher_id', 'l.account_id', 'l.debit', 'l.credit']).where('l.status', '=', 'posted').where('l.date', '>=', p.from).where('l.date', '<=', p.to)
      if (p.project_id) qb = qb.where('l.project_id', '=', p.project_id)
      const lines = (await qb.execute()) as Row[]
      const byV = new Map<string, Row[]>()
      for (const l of lines) byV.set(l.voucher_id, [...(byV.get(l.voucher_id) ?? []), l])
      const cat = (a: AccRow | undefined): string => {
        if (!a) return 'Operating'
        if (['fixed_asset', 'accumulated_depreciation'].includes(a.subtype)) return 'Investing'
        if (['loan', 'capital'].includes(a.subtype) || a.type === 'equity') return 'Financing'
        return 'Operating'
      }
      const agg = new Map<string, number>()
      for (const [, ls] of byV) {
        const cashNet = ls.filter((l) => cashIds.has(l.account_id)).reduce((s, l) => s + Number(l.debit) - Number(l.credit), 0)
        if (!cashNet) continue
        const others = ls.filter((l) => !cashIds.has(l.account_id))
        if (!others.length) continue
        const totalOther = others.reduce((s, l) => s + Math.abs(Number(l.debit) - Number(l.credit)), 0) || 1
        for (const o of others) {
          const a = byId.get(o.account_id)
          const share = Math.round((cashNet * Math.abs(Number(o.debit) - Number(o.credit))) / totalOther)
          const k = `${cat(a)}|${a?.name ?? 'Other'}`
          agg.set(k, (agg.get(k) ?? 0) + share)
        }
      }
      const rows: Row[] = []
      let net = 0
      for (const section of ['Operating', 'Investing', 'Financing']) {
        rows.push({ name: `${section.toUpperCase()} ACTIVITIES`, amount: null, _group: true })
        let t = 0
        for (const [k, v] of [...agg.entries()].filter(([k]) => k.startsWith(section + '|')).sort((a, b) => b[1] - a[1])) {
          rows.push({ name: '   ' + k.split('|')[1], amount: v })
          t += v
        }
        rows.push({ name: `Net cash from ${section.toLowerCase()} activities`, amount: t, _group: true })
        net += t
      }
      const cashList = [...cashIds]
      const opening = await balances(q, ctx, { to: addDay(p.from, -1), accountIds: cashList, project: p.project_id })
      const ob = [...opening.values()].reduce((s, b) => s + b.d - b.c, 0)
      rows.push({ name: 'Net increase / (decrease) in cash', amount: net, _group: true }, { name: 'Opening cash & bank', amount: ob }, { name: 'Closing cash & bank', amount: ob + net, _group: true })
      return { title: 'Cash flow statement (direct method)', subtitle: period(p), columns: [C.t('name', 'Particulars', 420), { key: 'amount', label: 'Amount', type: 'money', width: 160 }], rows }
    }
  },
  {
    id: 'receivable_ageing',
    module: 'accounts',
    group: 'Receivables & payables',
    title: ['Customer dues ageing', 'গ্রাহক বকেয়া এজিং'],
    params: [P.asOf(), P.project()],
    async run(q, ctx, p) {
      let qb = base(q, ctx, 'installments', 'i')
        .innerJoin('bookings as b', 'b.id', 'i.booking_id')
        .innerJoin('customers as c', 'c.id', 'b.customer_id')
        .innerJoin('units as u', 'u.id', 'b.unit_id')
        .select(['b.id as booking_id', 'b.code', 'c.name as customer', 'c.mobile', 'u.code as unit', 'i.due_date', 'i.amount', 'i.paid', 'i.waived', 'i.status'])
        .where('b.deleted_at', 'is', null)
        .where('b.status', 'in', ['active', 'completed'])
        .where('i.status', 'in', ['due', 'partial'])
        .where('i.due_date', '<=', p.as_of)
      if (p.project_id) qb = qb.where('b.project_id', '=', p.project_id)
      const lines = (await qb.execute()) as Row[]
      const by = new Map<string, Row>()
      for (const l of lines) {
        const out = Number(l.amount) - Number(l.paid) - Number(l.waived)
        if (out <= 0) continue
        const r = by.get(l.booking_id) ?? { booking_id: l.booking_id, code: l.code, customer: l.customer, mobile: l.mobile, unit: l.unit, d0_30: 0, d31_60: 0, d61_90: 0, d90p: 0, total: 0 }
        const bkt = ageBucket(l.due_date, p.as_of)
        if (bkt !== 'current') r[bkt] += out
        else r.d0_30 += out
        r.total += out
        by.set(l.booking_id, r)
      }
      const rows = [...by.values()].sort((a, b) => b.total - a.total)
      return result('Customer dues ageing', [C.t('code', 'Booking', 120), C.t('customer', 'Customer', 200), C.t('mobile', 'Mobile', 130), C.t('unit', 'Unit', 80), C.m('d0_30', '0–30 days'), C.m('d31_60', '31–60'), C.m('d61_90', '61–90'), C.m('d90p', '90+'), C.m('total', 'Total overdue')], rows, { subtitle: period(p), drill: { entity: 'bookings', idField: 'booking_id' }, chart: { type: 'bar', x: 'customer', series: [{ key: 'total', label: 'Overdue' }] } })
    }
  },
  {
    id: 'payable_ageing',
    module: 'accounts',
    group: 'Receivables & payables',
    title: ['Payables ageing (vendors & contractors)', 'দেনা এজিং'],
    params: [P.asOf()],
    async run(q, ctx, p) {
      const bills = (await base(q, ctx, 'purchase_bills', 'b').innerJoin('vendors as v', 'v.id', 'b.vendor_id').select(['b.id', 'b.code', 'b.due_date', 'b.date', 'b.payable', 'b.paid_amount', 'v.name as party']).where('b.status', 'in', ['posted', 'partially_paid']).execute()) as Row[]
      const ra = (await base(q, ctx, 'ra_bills', 'b').innerJoin('contractors as c', 'c.id', 'b.contractor_id').select(['b.id', 'b.code', 'b.date', 'b.net_payable as payable', 'b.paid_amount', 'c.name as party']).where('b.status', 'in', ['posted', 'partially_paid']).execute()) as Row[]
      const rows: Row[] = []
      for (const [list, kind] of [[bills, 'Vendor'], [ra, 'Contractor']] as const) {
        for (const b of list) {
          const out = Number(b.payable) - Number(b.paid_amount || 0)
          if (out <= 0) continue
          const bkt = ageBucket(b.due_date ?? b.date, p.as_of)
          rows.push({ kind, party: b.party, code: b.code, date: b.date, due_date: b.due_date ?? b.date, current: bkt === 'current' ? out : 0, d0_30: bkt === 'd0_30' ? out : 0, d31_60: bkt === 'd31_60' ? out : 0, d61_90: bkt === 'd61_90' ? out : 0, d90p: bkt === 'd90p' ? out : 0, total: out })
        }
      }
      rows.sort((a, b) => b.total - a.total)
      return result('Payables ageing', [C.t('kind', 'Type', 90), C.t('party', 'Party', 200), C.t('code', 'Bill', 120), C.d('due_date', 'Due'), C.m('current', 'Not due'), C.m('d0_30', '0–30'), C.m('d31_60', '31–60'), C.m('d61_90', '61–90'), C.m('d90p', '90+'), C.m('total', 'Total')], rows, { subtitle: period(p) })
    }
  },
  {
    id: 'party_ledger',
    module: 'accounts',
    group: 'Receivables & payables',
    title: ['Party ledger', 'পক্ষভিত্তিক খতিয়ান'],
    params: [P.enumOf('party_type', ['customer', 'vendor', 'contractor', 'landowner', 'employee', 'worker'], 'Party type', 'পক্ষের ধরন'), { name: 'party_id', label: ['Party', 'পক্ষ'], type: 'ref', ref: 'customers', required: true }, P.from('2000-01-01'), P.to()],
    async run(q, ctx, p) {
      if (!p.party_id) throw E.validation('Choose a party.')
      const pt = p.party_type || 'customer'
      const party = (await base(q, ctx, PARTY_ENTITY[pt]).selectAll().where('id', '=', p.party_id).executeTakeFirst()) as Row
      const lines = (await base(q, ctx, 'voucher_lines', 'l')
        .innerJoin('vouchers as v', 'v.id', 'l.voucher_id')
        .innerJoin('accounts as a', 'a.id', 'l.account_id')
        .select(['l.date', 'v.code', 'v.id as voucher_id', 'v.narration', 'a.name as account', 'l.debit', 'l.credit'])
        .where('l.party_type', '=', pt)
        .where('l.party_id', '=', p.party_id)
        .where('l.status', '=', 'posted')
        .where('l.date', '<=', p.to)
        .orderBy('l.date')
        .execute()) as Row[]
      let bal = 0
      const rows: Row[] = []
      let ob = 0
      for (const l of lines) {
        const d = Number(l.debit) - Number(l.credit)
        if (l.date < p.from) {
          ob += d
          continue
        }
        if (!rows.length) rows.push({ date: p.from, narration: 'Opening balance', balance: ob })
        bal = (rows.length ? rows[rows.length - 1].balance : ob) + d
        rows.push({ date: l.date, code: l.code, voucher_id: l.voucher_id, account: l.account, narration: l.narration, debit: Number(l.debit), credit: Number(l.credit), balance: bal })
      }
      if (!rows.length) rows.push({ date: p.from, narration: 'Opening balance', balance: ob })
      return result(`Party ledger: ${party?.name ?? ''}`, [C.d('date', 'Date'), C.t('code', 'Voucher', 120), C.t('account', 'Account', 200), C.t('narration', 'Particulars', 300), C.m('debit', 'Debit'), C.m('credit', 'Credit'), C.m('balance', 'Balance (Dr+)', false)], rows, { subtitle: period(p), drill: { entity: 'vouchers', idField: 'voucher_id' } })
    }
  },
  {
    id: 'expense_analysis',
    module: 'accounts',
    group: 'Management',
    title: ['Expense analysis', 'ব্যয় বিশ্লেষণ'],
    params: [P.from(), P.to(), P.project()],
    async run(q, ctx, p) {
      const accs = await accounts(q, ctx)
      const bal = await balances(q, ctx, { from: p.from, to: p.to, project: p.project_id, excludeClosing: true })
      const rows = accs
        .filter((a) => a.type === 'expense' && !a.is_group)
        .map((a) => ({ id: a.id, code: a.code, name: a.name, amount: (bal.get(a.id)?.d ?? 0) - (bal.get(a.id)?.c ?? 0) }))
        .filter((r) => r.amount)
        .sort((a, b) => b.amount - a.amount)
      const total = rows.reduce((s, r) => s + r.amount, 0) || 1
      return result('Expense analysis', [C.t('code', 'Code', 80), C.t('name', 'Account', 280), C.m('amount', 'Amount'), C.p('share', '% of total')], rows.map((r): Row => ({ ...r, share: (r.amount * 100) / total })), { subtitle: period(p), chart: { type: 'pie', x: 'name', series: [{ key: 'amount', label: 'Amount' }] }, drill: { entity: 'accounts', idField: 'id' } })
    }
  },
  {
    id: 'project_profitability',
    module: 'accounts',
    group: 'Management',
    title: ['Project profitability', 'প্রকল্পভিত্তিক লাভজনকতা'],
    params: [],
    async run(q, ctx) {
      const projects = (await base(q, ctx, 'projects').selectAll().execute()) as Row[]
      const accs = await accounts(q, ctx)
      const key = new Map(accs.map((a) => [a.id, a]))
      const lines = (await base(q, ctx, 'voucher_lines').select(['project_id', 'account_id', 'debit', 'credit']).where('status', '=', 'posted').where('project_id', 'is not', null).execute()) as Row[]
      const units = (await base(q, ctx, 'units').select(['project_id', 'status', 'total_price']).execute()) as Row[]
      const bookings = (await base(q, ctx, 'bookings').select(['project_id', 'net_price', 'paid_total', 'status']).where('status', 'in', ['active', 'completed', 'handed_over']).execute()) as Row[]
      const rows = projects.map((pr) => {
        let revenue = 0
        let cogs = 0
        let wip = 0
        for (const l of lines.filter((x) => x.project_id === pr.id)) {
          const a = key.get(l.account_id)
          if (!a) continue
          const net = Number(l.debit) - Number(l.credit)
          if (a.system_key === 'sales_revenue') revenue -= net
          else if (a.system_key === 'cost_of_sales') cogs += net
          else if (a.subtype === 'wip') wip += net
        }
        const bs = bookings.filter((b) => b.project_id === pr.id)
        const sold = bs.reduce((s, b) => s + Number(b.net_price), 0)
        const collected = bs.reduce((s, b) => s + Number(b.paid_total || 0), 0)
        const unsold = units.filter((u) => u.project_id === pr.id && ['available', 'hold'].includes(u.status)).reduce((s, u) => s + Number(u.total_price || 0), 0)
        const totalCost = wip + cogs
        const expectedRevenue = sold + unsold
        const margin = expectedRevenue - Math.max(Number(pr.budget || 0), totalCost)
        return { id: pr.id, project: pr.name, budget: Number(pr.budget || 0), cost: totalCost, sold, collected, unsold, revenue, cogs, margin, margin_pct: expectedRevenue ? (margin * 100) / expectedRevenue : 0, progress: Number(pr.progress_pct || 0) }
      })
      return result('Project profitability', [C.t('project', 'Project', 200), C.m('budget', 'Budget'), C.m('cost', 'Cost to date'), C.p('progress', 'Progress %'), C.m('sold', 'Sales value'), C.m('collected', 'Collected'), C.m('unsold', 'Unsold stock'), C.m('revenue', 'Revenue recognised'), C.m('margin', 'Projected margin'), C.p('margin_pct', 'Margin %')], rows, { drill: { entity: 'projects', idField: 'id' }, chart: { type: 'bar', x: 'project', series: [{ key: 'sold', label: 'Sales' }, { key: 'cost', label: 'Cost' }, { key: 'collected', label: 'Collected' }] } })
    }
  },
  {
    id: 'cash_forecast',
    module: 'accounts',
    group: 'Management',
    title: ['Cash flow forecast (collections vs construction spend)', 'নগদ প্রবাহ পূর্বাভাস'],
    params: [P.int('months', 'Months ahead', 'আগামী মাস', 12), P.project()],
    async run(q, ctx, p) {
      const months = Math.min(36, Math.max(1, Number(p.months) || 12))
      const start = todayISO().slice(0, 7)
      const keys = Array.from({ length: months }, (_, i) => addMonths(start + '-01', i).slice(0, 7))
      let iq = base(q, ctx, 'installments', 'i').innerJoin('bookings as b', 'b.id', 'i.booking_id').select(['i.due_date', 'i.amount', 'i.paid', 'i.waived']).where('b.status', '=', 'active').where('b.deleted_at', 'is', null).where('i.status', 'in', ['due', 'partial', 'pending_milestone'])
      if (p.project_id) iq = iq.where('b.project_id', '=', p.project_id)
      const inst = (await iq.execute()) as Row[]
      const inflow = new Map<string, number>()
      let overdue = 0
      for (const i of inst) {
        const out = Number(i.amount) - Number(i.paid) - Number(i.waived)
        if (out <= 0) continue
        const k = monthKey(i.due_date)
        if (!k || k < start) overdue += out
        else inflow.set(k, (inflow.get(k) ?? 0) + out)
      }
      // construction spend run-rate: average monthly WIP debits over the last 6 months
      const accs = await accounts(q, ctx)
      const wipIds = accs.filter((a) => a.subtype === 'wip').map((a) => a.id)
      const since = addMonths(start + '-01', -6)
      let wq = base(q, ctx, 'voucher_lines').select(['debit', 'credit']).where('status', '=', 'posted').where('account_id', 'in', wipIds.length ? wipIds : ['-']).where('date', '>=', since)
      if (p.project_id) wq = wq.where('project_id', '=', p.project_id)
      const wip = (await wq.execute()) as Row[]
      const runRate = Math.round(wip.reduce((s, l) => s + Number(l.debit) - Number(l.credit), 0) / 6)
      const bills = (await base(q, ctx, 'purchase_bills').select(['due_date', 'payable', 'paid_amount']).where('status', 'in', ['posted', 'partially_paid']).execute()) as Row[]
      const billOut = new Map<string, number>()
      for (const b of bills) {
        const k = monthKey(b.due_date) < start ? start : monthKey(b.due_date)
        billOut.set(k, (billOut.get(k) ?? 0) + Number(b.payable) - Number(b.paid_amount || 0))
      }
      let cum = 0
      const rows = keys.map((k, i) => {
        const collections = (inflow.get(k) ?? 0) + (i === 0 ? Math.round(overdue * 0.5) : 0)
        const spend = runRate + (billOut.get(k) ?? 0)
        cum += collections - spend
        return { month: k, collections, spend, net: collections - spend, cumulative: cum }
      })
      return result('Cash flow forecast', [C.t('month', 'Month', 100), C.m('collections', 'Expected collections'), C.m('spend', 'Expected construction spend & bills'), C.m('net', 'Net'), C.m('cumulative', 'Cumulative', false)], rows, { subtitle: `Includes 50% of current overdue (${Math.round(overdue / 100).toLocaleString()} Tk) in month 1; spend run-rate ${Math.round(runRate / 100).toLocaleString()} Tk/month`, chart: { type: 'bar', x: 'month', series: [{ key: 'collections', label: 'Collections' }, { key: 'spend', label: 'Spend' }] } })
    }
  },
  {
    id: 'vat_register',
    module: 'accounts',
    group: 'Tax (Mushak)',
    title: ['VAT register (purchase & VDS) — Mushak 6.1/6.6 style', 'ভ্যাট রেজিস্টার (মূসক)'],
    params: [P.from(), P.to()],
    async run(q, ctx, p) {
      const bills = (await base(q, ctx, 'purchase_bills', 'b').innerJoin('vendors as v', 'v.id', 'b.vendor_id').select(['b.date', 'b.code', 'b.bill_no', 'b.mushak_no', 'v.name as party', 'v.bin', 'b.subtotal', 'b.vat_amount', 'b.vds_amount']).where('b.status', 'in', ['posted', 'partially_paid', 'paid']).where('b.date', '>=', p.from).where('b.date', '<=', p.to).orderBy('b.date').execute()) as Row[]
      const ra = (await base(q, ctx, 'ra_bills', 'b').innerJoin('contractors as c', 'c.id', 'b.contractor_id').select(['b.date', 'b.code', 'c.name as party', 'c.bin', 'b.gross_amount as subtotal', 'b.vat_amount as vds_amount']).where('b.status', 'in', ['posted', 'partially_paid', 'paid']).where('b.date', '>=', p.from).where('b.date', '<=', p.to).orderBy('b.date').execute()) as Row[]
      const rows = [...bills.map((b): Row => ({ ...b, kind: 'Purchase' })), ...ra.map((b): Row => ({ ...b, kind: 'Contractor', vat_amount: 0 }))].map((r): Row => ({ ...r, subtotal: Number(r.subtotal || 0), vat_amount: Number(r.vat_amount || 0), vds_amount: Number(r.vds_amount || 0) }))
      rows.sort((a, b) => String(a.date).localeCompare(String(b.date)))
      return result('VAT register', [C.d('date', 'Date'), C.t('kind', 'Type', 90), C.t('code', 'Doc no.', 120), C.t('mushak_no', 'Mushak 6.3', 100), C.t('party', 'Supplier', 200), C.t('bin', 'BIN', 120), C.m('subtotal', 'Value'), C.m('vat_amount', 'Input VAT'), C.m('vds_amount', 'VDS deducted (6.6)')], rows, { subtitle: period(p) })
    }
  },
  {
    id: 'ait_register',
    module: 'accounts',
    group: 'Tax (Mushak)',
    title: ['AIT / TDS deduction register', 'উৎসে কর কর্তন রেজিস্টার'],
    params: [P.from(), P.to()],
    async run(q, ctx, p) {
      const bills = (await base(q, ctx, 'purchase_bills', 'b').innerJoin('vendors as v', 'v.id', 'b.vendor_id').select(['b.date', 'b.code', 'v.name as party', 'v.tin', 'b.subtotal as base', 'b.ait_pct as rate', 'b.ait_amount as tax']).where('b.status', 'in', ['posted', 'partially_paid', 'paid']).where('b.ait_amount', '>', 0).where('b.date', '>=', p.from).where('b.date', '<=', p.to).execute()) as Row[]
      const ra = (await base(q, ctx, 'ra_bills', 'b').innerJoin('contractors as c', 'c.id', 'b.contractor_id').select(['b.date', 'b.code', 'c.name as party', 'c.tin', 'b.gross_amount as base', 'b.ait_amount as tax']).where('b.status', 'in', ['posted', 'partially_paid', 'paid']).where('b.ait_amount', '>', 0).where('b.date', '>=', p.from).where('b.date', '<=', p.to).execute()) as Row[]
      const slips = (await base(q, ctx, 'payslips', 's').innerJoin('payroll_runs as r', 'r.id', 's.payroll_run_id').innerJoin('employees as e', 'e.id', 's.employee_id').select(['r.month', 'e.name as party', 's.gross as base', 's.tax']).where('r.status', '=', 'posted').where('s.tax', '>', 0).execute()) as Row[]
      const rows = [
        ...bills.map((b): Row => ({ ...b, section: 'Supply (Sec. 89)' })),
        ...ra.map((b): Row => ({ ...b, section: 'Contractor (Sec. 89)' })),
        ...slips.filter((s) => `${s.month}-01` >= p.from.slice(0, 8) + '01' && `${s.month}-01` <= p.to).map((s) => ({ date: `${s.month}-28`, code: 'Salary ' + s.month, party: s.party, base: s.base, tax: s.tax, section: 'Salary (Sec. 86)' }))
      ].map((r): Row => ({ ...r, base: Number(r.base || 0), tax: Number(r.tax || 0) }))
      return result('AIT / TDS register', [C.d('date', 'Date'), C.t('section', 'Section', 150), C.t('code', 'Document', 130), C.t('party', 'Deductee', 200), C.t('tin', 'TIN', 120), C.m('base', 'Payment value'), C.m('tax', 'Tax deducted')], rows, { subtitle: period(p) })
    }
  },
  {
    id: 'pdc_register',
    module: 'accounts',
    group: 'Cash & bank',
    title: ['Post-dated cheque (PDC) register', 'পোস্ট-ডেটেড চেক রেজিস্টার'],
    params: [P.enumOf('direction', ['received', 'issued'], 'Direction', 'দিক')],
    async run(q, ctx, p) {
      let qb = base(q, ctx, 'cheques').selectAll().where('status', 'in', ['in_hand', 'deposited']).orderBy('cheque_date')
      if (p.direction) qb = qb.where('direction', '=', p.direction)
      const rows = ((await qb.execute()) as Row[]).map((r): Row => ({ ...r, amount: Number(r.amount), pdc: r.cheque_date > todayISO() ? 'Post-dated' : 'Due' }))
      return result('PDC register', [C.d('cheque_date', 'Cheque date'), C.t('direction', 'Direction', 90), C.t('cheque_no', 'Cheque no.', 110), C.t('bank_name', 'Bank', 150), C.t('party_name', 'Party', 200), C.t('pdc', 'Status', 100), C.t('status', 'Stage', 90), C.m('amount', 'Amount')], rows, { drill: { entity: 'cheques', idField: 'id' } })
    }
  },
  {
    id: 'bank_position',
    module: 'accounts',
    group: 'Cash & bank',
    title: ['Cash & bank position', 'নগদ ও ব্যাংক অবস্থান'],
    params: [P.asOf()],
    async run(q, ctx, p) {
      const banks = (await base(q, ctx, 'bank_accounts').selectAll().where('is_active', '=', 1).execute()) as Row[]
      const ids = [...new Set(banks.map((b) => b.account_id).filter(Boolean))]
      const bal = await balances(q, ctx, { to: p.as_of, accountIds: ids })
      const chq = await base(q, ctx, 'accounts').select(['id']).where('system_key', '=', 'cheque_in_hand').executeTakeFirst()
      const seen = new Set<string>()
      const rows: Row[] = []
      for (const b of banks) {
        if (seen.has(b.account_id)) continue
        seen.add(b.account_id)
        const x = bal.get(b.account_id) ?? { d: 0, c: 0 }
        rows.push({ id: b.id, name: b.name, type: b.type, bank: b.bank_name, account_no: b.account_no, balance: x.d - x.c })
      }
      if (chq && !seen.has((chq as Row).id)) {
        const x = (await balances(q, ctx, { to: p.as_of, accountIds: [(chq as Row).id] })).get((chq as Row).id) ?? { d: 0, c: 0 }
        if (x.d - x.c) rows.push({ name: 'Cheques in hand (undeposited)', type: 'cheque_in_hand', balance: x.d - x.c })
      }
      return result('Cash & bank position', [C.t('name', 'Account', 220), C.t('type', 'Type', 100), C.t('bank', 'Bank', 160), C.t('account_no', 'Account no.', 140), C.m('balance', 'Balance')], rows, { subtitle: period(p), drill: { entity: 'bank_accounts', idField: 'id' }, chart: { type: 'pie', x: 'name', series: [{ key: 'balance', label: 'Balance' }] } })
    }
  },
  {
    id: 'cost_center_summary',
    module: 'accounts',
    group: 'Management',
    title: ['Project-wise income & expenditure', 'প্রকল্পভিত্তিক আয়-ব্যয়'],
    params: [P.from(), P.to()],
    async run(q, ctx, p) {
      const accs = await accounts(q, ctx)
      const key = new Map(accs.map((a) => [a.id, a]))
      const lines = (await base(q, ctx, 'voucher_lines').select(['project_id', 'account_id', 'debit', 'credit']).where('status', '=', 'posted').where('date', '>=', p.from).where('date', '<=', p.to).execute()) as Row[]
      const names = await nameMap(q, ctx, 'projects', lines.map((l) => l.project_id))
      const by = new Map<string, Row>()
      for (const l of lines) {
        const a = key.get(l.account_id)
        if (!a) continue
        const k = l.project_id ?? 'none'
        const r = by.get(k) ?? { project: names.get(l.project_id) ?? 'Head office / unallocated', income: 0, expense: 0, wip: 0, collections: 0 }
        const net = Number(l.debit) - Number(l.credit)
        if (a.type === 'income') r.income -= net
        else if (a.type === 'expense') r.expense += net
        else if (a.subtype === 'wip') r.wip += net
        if (a.system_key === 'customer_advance') r.collections -= net
        by.set(k, r)
      }
      return result('Project-wise income & expenditure', [C.t('project', 'Project', 240), C.m('collections', 'Customer collections (net)'), C.m('wip', 'Construction spend (WIP)'), C.m('income', 'Income'), C.m('expense', 'Expense')], [...by.values()], { subtitle: period(p) })
    }
  },
  {
    id: 'loan_summary',
    module: 'accounts',
    group: 'Cash & bank',
    title: ['Loan summary', 'ঋণ সারাংশ'],
    params: [],
    async run(q, ctx) {
      const loans = (await base(q, ctx, 'loans').selectAll().execute()) as Row[]
      const tx = (await base(q, ctx, 'loan_transactions').selectAll().where('status', '=', 'posted').execute()) as Row[]
      const rows = loans.map((l) => {
        const t = tx.filter((x) => x.loan_id === l.id)
        const s = (k: string) => t.filter((x) => x.kind === k).reduce((a, x) => a + Number(x.amount), 0)
        return { id: l.id, code: l.code, lender: l.lender, type: l.type, sanction: Number(l.sanction_amount || 0), disbursed: s('disbursement'), repaid: s('principal_repayment'), interest: s('interest'), outstanding: s('disbursement') - s('principal_repayment'), rate: l.interest_rate }
      })
      return result('Loan summary', [C.t('code', 'Loan', 100), C.t('lender', 'Lender', 180), C.t('type', 'Type', 110), C.p('rate', 'Rate %'), C.m('sanction', 'Sanctioned'), C.m('disbursed', 'Disbursed'), C.m('repaid', 'Repaid'), C.m('interest', 'Interest paid'), C.m('outstanding', 'Outstanding')], rows, { drill: { entity: 'loans', idField: 'id' } })
    }
  },
  {
    id: 'fixed_asset_schedule',
    module: 'accounts',
    group: 'Management',
    title: ['Fixed asset schedule', 'স্থায়ী সম্পদ তফসিল'],
    params: [],
    async run(q, ctx) {
      const rows = ((await base(q, ctx, 'fixed_assets').selectAll().orderBy('category').execute()) as Row[]).map((a): Row => ({ ...a, cost: Number(a.cost), accumulated_dep: Number(a.accumulated_dep || 0), book_value: Number(a.cost) - Number(a.accumulated_dep || 0) }))
      return result('Fixed asset schedule', [C.t('code', 'Code', 90), C.t('name', 'Asset', 200), C.t('category', 'Category', 120), C.d('purchase_date', 'Purchased'), C.t('method', 'Method', 120), C.m('cost', 'Cost'), C.m('accumulated_dep', 'Accum. depreciation'), C.m('book_value', 'Book value')], rows, { drill: { entity: 'fixed_assets', idField: 'id' } })
    }
  }
]

function addDay(d: string, n: number): string {
  const x = new Date(d + 'T00:00:00')
  x.setDate(x.getDate() + n)
  return x.toISOString().slice(0, 10)
}

async function bookFor(q: Q, ctx: Ctx, accountIdValue: string, p: Row, title: string) {
  const ob = await balances(q, ctx, { to: addDay(p.from, -1), accountIds: [accountIdValue] })
  const o = ob.get(accountIdValue) ?? { d: 0, c: 0 }
  let running = o.d - o.c
  const lines = (await base(q, ctx, 'voucher_lines', 'l')
    .innerJoin('vouchers as v', 'v.id', 'l.voucher_id')
    .select(['l.date', 'v.code', 'v.id as voucher_id', 'v.narration', 'l.debit', 'l.credit'])
    .where('l.account_id', '=', accountIdValue)
    .where('l.status', '=', 'posted')
    .where('l.date', '>=', p.from)
    .where('l.date', '<=', p.to)
    .orderBy('l.date')
    .orderBy('v.code')
    .execute()) as Row[]
  const rows: Row[] = [{ date: p.from, narration: 'Opening balance', receipt: 0, payment: 0, balance: running }]
  for (const l of lines) {
    running += Number(l.debit) - Number(l.credit)
    rows.push({ date: l.date, code: l.code, voucher_id: l.voucher_id, narration: l.narration, receipt: Number(l.debit), payment: Number(l.credit), balance: running })
  }
  return result(title, [C.d('date', 'Date'), C.t('code', 'Voucher', 120), C.t('narration', 'Particulars', 360), C.m('receipt', 'Receipts'), C.m('payment', 'Payments'), C.m('balance', 'Balance', false)], rows, { subtitle: period(p), drill: { entity: 'vouchers', idField: 'voucher_id' } })
}
