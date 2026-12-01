/** Dashboard data for owner and role dashboards. Every widget carries a drill-down target. */
import type { DashboardData, Row } from '@shared/ipc'
import { todayISO, addMonths, addDays } from '@shared/bd'
import { db } from './db/manager'
import type { Ctx } from './core/context'
import { base } from './reports/util'

async function cashPosition(q: any, ctx: Ctx, projectId?: string): Promise<number> {
  const accs = (await base(q, ctx, 'accounts').select(['id']).where('subtype', 'in', ['cash', 'bank', 'mfs']).execute()) as Row[]
  if (!accs.length) return 0
  let qb = base(q, ctx, 'voucher_lines').select((eb: any) => [eb.fn.sum('debit').as('d'), eb.fn.sum('credit').as('c')]).where('status', '=', 'posted').where('account_id', 'in', accs.map((a) => a.id))
  if (projectId) qb = qb.where('project_id', '=', projectId)
  const r = (await qb.executeTakeFirst()) as Row
  return Number(r?.d ?? 0) - Number(r?.c ?? 0)
}

async function monthlySeries(q: any, ctx: Ctx, months: number, projectId?: string) {
  const start = addMonths(todayISO().slice(0, 7) + '-01', -(months - 1))
  let bq = base(q, ctx, 'bookings').select(['booking_date', 'net_price']).where('status', 'in', ['active', 'completed', 'handed_over']).where('booking_date', '>=', start)
  if (projectId) bq = bq.where('project_id', '=', projectId)
  const bk = (await bq.execute()) as Row[]
  let rq = base(q, ctx, 'receipts', 'r').leftJoin('bookings as b', 'b.id', 'r.booking_id').select(['r.date', 'r.amount']).where('r.status', '=', 'posted').where('r.date', '>=', start)
  if (projectId) rq = rq.where('b.project_id', '=', projectId)
  const rc = (await rq.execute()) as Row[]
  return Array.from({ length: months }, (_, i) => {
    const k = addMonths(start, i).slice(0, 7)
    return {
      month: k,
      sales: bk.filter((x) => String(x.booking_date).startsWith(k)).reduce((s, x) => s + Number(x.net_price), 0),
      collections: rc.filter((x) => String(x.date).startsWith(k)).reduce((s, x) => s + Number(x.amount), 0)
    }
  })
}

async function dues(q: any, ctx: Ctx, projectId?: string) {
  const today = todayISO()
  let qb = base(q, ctx, 'installments', 'i').innerJoin('bookings as b', 'b.id', 'i.booking_id').select(['i.due_date', 'i.amount', 'i.paid', 'i.waived', 'i.status']).where('b.deleted_at', 'is', null).where('b.status', '=', 'active').where('i.status', 'in', ['due', 'partial', 'pending_milestone'])
  if (projectId) qb = qb.where('b.project_id', '=', projectId)
  const rows = (await qb.execute()) as Row[]
  let overdue = 0
  let dueSoon = 0
  let receivable = 0
  const soon = addDays(today, 30)
  for (const r of rows) {
    const o = Number(r.amount) - Number(r.paid || 0) - Number(r.waived || 0)
    if (o <= 0) continue
    receivable += o
    if (r.status !== 'pending_milestone' && r.due_date && r.due_date < today) overdue += o
    else if (r.due_date && r.due_date <= soon) dueSoon += o
  }
  return { overdue, dueSoon, receivable }
}

async function payables(q: any, ctx: Ctx): Promise<number> {
  const b = (await base(q, ctx, 'purchase_bills').select(['payable', 'paid_amount']).where('status', 'in', ['posted', 'partially_paid']).execute()) as Row[]
  const r = (await base(q, ctx, 'ra_bills').select(['net_payable', 'paid_amount']).where('status', 'in', ['posted', 'partially_paid']).execute()) as Row[]
  return b.reduce((s, x) => s + Number(x.payable) - Number(x.paid_amount || 0), 0) + r.reduce((s, x) => s + Number(x.net_payable) - Number(x.paid_amount || 0), 0)
}

async function alerts(q: any, ctx: Ctx) {
  const out: DashboardData['alerts'] = []
  const today = todayISO()
  const pend = (await base(q, ctx, 'approval_requests').select((eb: any) => eb.fn.countAll().as('n')).where('status', '=', 'pending').executeTakeFirst()) as Row
  if (Number(pend?.n)) out.push({ level: 'warn', text: `${pend.n} document(s) waiting for approval`, entity: 'approval_requests' })
  const permits = (await base(q, ctx, 'permits').select(['id', 'permit_type', 'expiry_date']).where('expiry_date', 'is not', null).where('expiry_date', '<=', addDays(today, 30)).where('status', '<>', 'expired').execute()) as Row[]
  for (const p of permits.slice(0, 3)) out.push({ level: p.expiry_date < today ? 'bad' : 'warn', text: `Permit ${p.permit_type} ${p.expiry_date < today ? 'expired' : 'expires'} on ${p.expiry_date}`, entity: 'permits', id: p.id })
  const chq = (await base(q, ctx, 'cheques').select((eb: any) => eb.fn.countAll().as('n')).where('status', 'in', ['in_hand', 'deposited']).where('cheque_date', '<=', today).executeTakeFirst()) as Row
  if (Number(chq?.n)) out.push({ level: 'info', text: `${chq.n} cheque(s) due for deposit/clearing`, entity: 'cheques' })
  const delayed = (await base(q, ctx, 'milestones').select(['id', 'name', 'planned_end']).where('status', '<>', 'completed').where('planned_end', '<', today).execute()) as Row[]
  for (const m of delayed.slice(0, 3)) out.push({ level: 'warn', text: `Milestone delayed: ${m.name} (planned ${m.planned_end})`, entity: 'milestones', id: m.id })
  const snags = (await base(q, ctx, 'snags').select((eb: any) => eb.fn.countAll().as('n')).where('status', 'in', ['open', 'in_progress']).where('severity', 'in', ['high', 'critical']).executeTakeFirst()) as Row
  if (Number(snags?.n)) out.push({ level: 'bad', text: `${snags.n} high-severity snag(s) open`, entity: 'snags' })
  return out
}

export async function dashboard(ctx: Ctx, kind: string, projectId?: string): Promise<DashboardData> {
  const q = db().db
  const today = todayISO()
  const monthStart = today.slice(0, 8) + '01'
  if (kind === 'owner' || kind === 'accounts' || kind === 'sales') {
    const series = await monthlySeries(q, ctx, 12, projectId)
    const thisMonth = series[series.length - 1]
    const d = await dues(q, ctx, projectId)
    const cash = await cashPosition(q, ctx)
    const pay = await payables(q, ctx)
    let uq = base(q, ctx, 'units').select(['status', 'total_price', 'size_sft'])
    if (projectId) uq = uq.where('project_id', '=', projectId)
    const units = (await uq.execute()) as Row[]
    const unsold = units.filter((u) => ['available', 'hold'].includes(u.status))
    const projects = (await base(q, ctx, 'projects').selectAll().where('status', '<>', 'handed_over').execute()) as Row[]
    const target = projects.reduce((s, p) => s + Number(p.sales_target || 0), 0) / 12
    const wipLines = (await base(q, ctx, 'voucher_lines', 'l').innerJoin('accounts as a', 'a.id', 'l.account_id').select(['l.project_id', 'l.debit', 'l.credit']).where('l.status', '=', 'posted').where('a.subtype', 'in', ['wip', 'cost_of_sales']).execute()) as Row[]
    const costByProject = projects.map((p) => ({ project: p.name, budget: Number(p.budget || 0), cost: wipLines.filter((l) => l.project_id === p.id).reduce((s, l) => s + Number(l.debit) - Number(l.credit), 0), progress: Number(p.progress_pct || 0), id: p.id }))
    const statusCount: Record<string, number> = {}
    for (const u of units) statusCount[u.status] = (statusCount[u.status] ?? 0) + 1
    const topOverdue = (await base(q, ctx, 'installments', 'i')
      .innerJoin('bookings as b', 'b.id', 'i.booking_id')
      .innerJoin('customers as c', 'c.id', 'b.customer_id')
      .select(['b.id', 'b.code', 'c.name as customer', 'c.mobile', 'i.due_date', 'i.amount', 'i.paid', 'i.waived'])
      .where('b.status', '=', 'active')
      .where('b.deleted_at', 'is', null)
      .where('i.status', 'in', ['due', 'partial'])
      .where('i.due_date', '<', today)
      .execute()) as Row[]
    const byBooking = new Map<string, Row>()
    for (const r of topOverdue) {
      const x = byBooking.get(r.id) ?? { id: r.id, code: r.code, customer: r.customer, mobile: r.mobile, overdue: 0, since: r.due_date }
      x.overdue += Number(r.amount) - Number(r.paid || 0) - Number(r.waived || 0)
      if (r.due_date < x.since) x.since = r.due_date
      byBooking.set(r.id, x)
    }
    const overdueList = [...byBooking.values()].sort((a, b) => b.overdue - a.overdue).slice(0, 8)
    const kpis: DashboardData['kpis'] = [
      { id: 'cash', title: ['Cash & bank', 'নগদ ও ব্যাংক'], value: cash, format: 'money', tone: cash >= 0 ? 'good' : 'bad', drill: { kind: 'report', target: 'bank_position' } },
      { id: 'collections', title: ['Collections this month', 'এ মাসের কালেকশন'], value: thisMonth.collections, format: 'money', sub: target ? `Target ${Math.round((thisMonth.collections * 100) / target)}%` : undefined, tone: 'neutral', drill: { kind: 'report', target: 'collection_report', params: { from: monthStart, to: today } } },
      { id: 'sales', title: ['Sales this month', 'এ মাসের বিক্রয়'], value: thisMonth.sales, format: 'money', drill: { kind: 'report', target: 'sales_velocity' } },
      { id: 'overdue', title: ['Overdue dues', 'মেয়াদোত্তীর্ণ বকেয়া'], value: d.overdue, format: 'money', tone: d.overdue > 0 ? 'bad' : 'good', drill: { kind: 'report', target: 'receivable_ageing' } },
      { id: 'due_soon', title: ['Due in next 30 days', 'আগামী ৩০ দিনে প্রদেয়'], value: d.dueSoon, format: 'money', tone: 'warn', drill: { kind: 'report', target: 'installment_due_list' } },
      { id: 'receivable', title: ['Total receivable from sales', 'বিক্রয় থেকে মোট পাওনা'], value: d.receivable, format: 'money', drill: { kind: 'report', target: 'dues_overdue' } },
      { id: 'unsold', title: ['Unsold inventory', 'অবিক্রীত ইনভেন্টরি'], value: unsold.reduce((s, u) => s + Number(u.total_price || 0), 0), format: 'money', sub: `${unsold.length} units`, drill: { kind: 'report', target: 'unsold_inventory' } },
      { id: 'payables', title: ['Payables', 'দেনা'], value: pay, format: 'money', tone: 'warn', drill: { kind: 'report', target: 'payable_ageing' } }
    ]
    const charts: DashboardData['charts'] = [
      { id: 'velocity', title: ['Sales & collections (12 months)', 'বিক্রয় ও কালেকশন (১২ মাস)'], type: 'bar', data: series, x: 'month', series: [{ key: 'sales', label: ['Sales', 'বিক্রয়'] }, { key: 'collections', label: ['Collections', 'কালেকশন'] }], format: 'money', drill: { kind: 'report', target: 'sales_velocity' } },
      { id: 'inventory', title: ['Unit status', 'ইউনিট অবস্থা'], type: 'pie', data: Object.entries(statusCount).map(([status, count]) => ({ status, count })), x: 'status', series: [{ key: 'count', label: ['Units', 'ইউনিট'] }], format: 'int', drill: { kind: 'report', target: 'unit_inventory_status' } },
      { id: 'cost', title: ['Construction cost vs budget', 'নির্মাণ খরচ বনাম বাজেট'], type: 'bar', data: costByProject, x: 'project', series: [{ key: 'budget', label: ['Budget', 'বাজেট'] }, { key: 'cost', label: ['Cost to date', 'এ পর্যন্ত খরচ'] }], format: 'money', drill: { kind: 'report', target: 'project_profitability' } }
    ]
    const lists: DashboardData['lists'] = [
      { id: 'overdue', title: ['Top overdue customers', 'শীর্ষ বকেয়া গ্রাহক'], rows: overdueList, columns: [{ key: 'customer', label: 'Customer' }, { key: 'code', label: 'Booking' }, { key: 'since', label: 'Since', type: 'date' }, { key: 'overdue', label: 'Overdue', type: 'money' }], drill: { entity: 'bookings', idField: 'id' } },
      { id: 'progress', title: ['Project progress', 'প্রকল্প অগ্রগতি'], rows: costByProject, columns: [{ key: 'project', label: 'Project' }, { key: 'progress', label: 'Progress', type: 'percent' }, { key: 'cost', label: 'Cost', type: 'money' }], drill: { entity: 'projects', idField: 'id' } }
    ]
    if (kind === 'sales') {
      const leads = (await base(q, ctx, 'leads').select(['stage']).execute()) as Row[]
      const st: Record<string, number> = {}
      for (const l of leads) st[l.stage] = (st[l.stage] ?? 0) + 1
      const fu = (await base(q, ctx, 'leads').select(['id', 'name', 'mobile', 'next_followup', 'stage']).where('next_followup', '<=', today).where('stage', 'not in', ['booked', 'lost']).orderBy('next_followup').execute()) as Row[]
      kpis.splice(0, 1, { id: 'leads', title: ['Open leads', 'চলমান লিড'], value: leads.filter((l) => !['booked', 'lost'].includes(l.stage)).length, format: 'int', drill: { kind: 'entity', target: 'leads' } })
      kpis.splice(7, 1, { id: 'followups', title: ['Follow-ups due', 'নির্ধারিত ফলো-আপ'], value: fu.length, format: 'int', tone: fu.length ? 'warn' : 'good', drill: { kind: 'report', target: 'followup_due' } })
      charts.splice(2, 1, { id: 'pipeline', title: ['Lead pipeline', 'লিড পাইপলাইন'], type: 'bar', data: ['new', 'contacted', 'site_visit', 'negotiation', 'booked', 'lost'].map((s) => ({ stage: s, count: st[s] ?? 0 })), x: 'stage', series: [{ key: 'count', label: ['Leads', 'লিড'] }], format: 'int', drill: { kind: 'entity', target: 'leads' } })
      lists.splice(1, 1, { id: 'followups', title: ['Follow-ups due', 'নির্ধারিত ফলো-আপ'], rows: fu.slice(0, 10), columns: [{ key: 'name', label: 'Lead' }, { key: 'mobile', label: 'Mobile' }, { key: 'next_followup', label: 'Due', type: 'date' }], drill: { entity: 'leads', idField: 'id' } })
    }
    if (kind === 'accounts') {
      const months = Array.from({ length: 12 }, (_, i) => addMonths(today.slice(0, 7) + '-01', i - 11).slice(0, 7))
      const ie = (await base(q, ctx, 'voucher_lines', 'l').innerJoin('accounts as a', 'a.id', 'l.account_id').select(['l.date', 'a.type', 'l.debit', 'l.credit']).where('l.status', '=', 'posted').where('a.type', 'in', ['income', 'expense']).where('l.date', '>=', months[0] + '-01').execute()) as Row[]
      charts.splice(1, 1, { id: 'ie', title: ['Income vs expense', 'আয় বনাম ব্যয়'], type: 'line', data: months.map((m) => ({ month: m, income: ie.filter((x) => x.type === 'income' && String(x.date).startsWith(m)).reduce((s, x) => s + Number(x.credit) - Number(x.debit), 0), expense: ie.filter((x) => x.type === 'expense' && String(x.date).startsWith(m)).reduce((s, x) => s + Number(x.debit) - Number(x.credit), 0) })), x: 'month', series: [{ key: 'income', label: ['Income', 'আয়'] }, { key: 'expense', label: ['Expense', 'ব্যয়'] }], format: 'money', drill: { kind: 'report', target: 'profit_loss' } })
      const recent = (await db().paginate(base(q, ctx, 'vouchers').select(['id', 'code', 'date', 'narration', 'total']).where('status', '=', 'posted').orderBy('created_at', 'desc'), 10, 0).execute()) as Row[]
      lists.splice(1, 1, { id: 'vouchers', title: ['Recent vouchers', 'সাম্প্রতিক ভাউচার'], rows: recent, columns: [{ key: 'code', label: 'Voucher' }, { key: 'date', label: 'Date', type: 'date' }, { key: 'narration', label: 'Narration' }, { key: 'total', label: 'Amount', type: 'money' }], drill: { entity: 'vouchers', idField: 'id' } })
    }
    return { kpis, charts, lists, alerts: await alerts(q, ctx) }
  }
  if (kind === 'site') {
    const since = addDays(today, -30)
    const dprs = (await base(q, ctx, 'dprs').select(['date', 'skilled', 'unskilled']).where('date', '>=', since).orderBy('date').execute()) as Row[]
    const att = (await base(q, ctx, 'labor_attendance').select(['date', 'wage', 'status']).where('date', '>=', monthStart).execute()) as Row[]
    const snags = (await base(q, ctx, 'snags').select(['id', 'description', 'severity', 'status', 'raised_date']).where('status', 'in', ['open', 'in_progress']).orderBy('raised_date', 'desc').execute()) as Row[]
    const ms = (await base(q, ctx, 'milestones').select(['id', 'name', 'progress_pct', 'planned_end', 'status']).where('status', '<>', 'completed').orderBy('planned_end').execute()) as Row[]
    const inc = (await base(q, ctx, 'incidents').select(['id']).where('date', '>=', since).execute()) as Row[]
    const projects = (await base(q, ctx, 'projects').select(['id', 'name', 'progress_pct']).where('status', '=', 'under_construction').execute()) as Row[]
    return {
      kpis: [
        { id: 'workers', title: ['Workers present today', 'আজ উপস্থিত শ্রমিক'], value: att.filter((a) => a.date === today && a.status !== 'absent').length, format: 'int', drill: { kind: 'entity', target: 'labor_attendance' } },
        { id: 'wages', title: ['Wages this month', 'এ মাসের মজুরি'], value: att.reduce((s, a) => s + Number(a.wage || 0), 0), format: 'money', drill: { kind: 'report', target: 'labor_summary' } },
        { id: 'snags', title: ['Open snags', 'খোলা ত্রুটি'], value: snags.length, format: 'int', tone: snags.length ? 'warn' : 'good', drill: { kind: 'entity', target: 'snags' } },
        { id: 'delayed', title: ['Delayed milestones', 'বিলম্বিত মাইলস্টোন'], value: ms.filter((m) => m.planned_end && m.planned_end < today).length, format: 'int', tone: 'bad', drill: { kind: 'entity', target: 'milestones' } },
        { id: 'dpr', title: ['DPRs (30 days)', 'ডিপিআর (৩০ দিন)'], value: dprs.length, format: 'int', drill: { kind: 'entity', target: 'dprs' } },
        { id: 'incidents', title: ['Safety incidents (30 days)', 'নিরাপত্তা ঘটনা (৩০ দিন)'], value: inc.length, format: 'int', tone: inc.length ? 'bad' : 'good', drill: { kind: 'entity', target: 'incidents' } }
      ],
      charts: [
        { id: 'manpower', title: ['Manpower trend', 'জনবল প্রবণতা'], type: 'area', data: dprs.map((d) => ({ date: d.date.slice(5), skilled: Number(d.skilled || 0), unskilled: Number(d.unskilled || 0) })), x: 'date', series: [{ key: 'skilled', label: ['Skilled', 'দক্ষ'] }, { key: 'unskilled', label: ['Unskilled', 'অদক্ষ'] }], format: 'int', drill: { kind: 'entity', target: 'dprs' } },
        { id: 'progress', title: ['Project progress', 'প্রকল্প অগ্রগতি'], type: 'bar', data: projects.map((p) => ({ project: p.name, progress: Number(p.progress_pct || 0) })), x: 'project', series: [{ key: 'progress', label: ['Progress %', 'অগ্রগতি %'] }], format: 'percent', drill: { kind: 'entity', target: 'milestones' } }
      ],
      lists: [
        { id: 'milestones', title: ['Upcoming milestones', 'আসন্ন মাইলস্টোন'], rows: ms.slice(0, 8), columns: [{ key: 'name', label: 'Milestone' }, { key: 'planned_end', label: 'Due', type: 'date' }, { key: 'progress_pct', label: 'Progress', type: 'percent' }], drill: { entity: 'milestones', idField: 'id' } },
        { id: 'snags', title: ['Open snags', 'খোলা ত্রুটি'], rows: snags.slice(0, 8), columns: [{ key: 'description', label: 'Snag' }, { key: 'severity', label: 'Severity' }, { key: 'raised_date', label: 'Raised', type: 'date' }], drill: { entity: 'snags', idField: 'id' } }
      ],
      alerts: await alerts(q, ctx)
    }
  }
  // store
  const moves = (await base(q, ctx, 'stock_moves', 'm').innerJoin('items as i', 'i.id', 'm.item_id').select((eb: any) => ['i.id', 'i.name', 'i.uom', 'i.reorder_level', eb.fn.sum('m.qty_in').as('qi'), eb.fn.sum('m.qty_out').as('qo'), eb.fn.sum('m.value').as('v')]).groupBy(['i.id', 'i.name', 'i.uom', 'i.reorder_level']).execute()) as Row[]
  const low = moves.filter((m) => Number(m.reorder_level || 0) > 0 && Number(m.qi) - Number(m.qo) <= Number(m.reorder_level))
  const pendingPo = (await base(q, ctx, 'purchase_orders').select(['id', 'code', 'delivery_date', 'total']).where('status', 'in', ['approved', 'partially_received']).orderBy('delivery_date').execute()) as Row[]
  const issues = (await base(q, ctx, 'material_issues').select(['project_id', 'total']).where('status', '=', 'posted').where('date', '>=', monthStart).execute()) as Row[]
  const grns = (await base(q, ctx, 'grns').select(['total']).where('status', '=', 'posted').where('date', '>=', monthStart).execute()) as Row[]
  const projects = (await base(q, ctx, 'projects').select(['id', 'name']).execute()) as Row[]
  return {
    kpis: [
      { id: 'stock', title: ['Stock value', 'স্টক মূল্য'], value: moves.reduce((s, m) => s + Number(m.v || 0), 0), format: 'money', drill: { kind: 'report', target: 'stock_balance' } },
      { id: 'low', title: ['Low-stock items', 'কম স্টক আইটেম'], value: low.length, format: 'int', tone: low.length ? 'bad' : 'good', drill: { kind: 'report', target: 'stock_balance' } },
      { id: 'pos', title: ['Pending purchase orders', 'অপেক্ষমাণ ক্রয় আদেশ'], value: pendingPo.length, format: 'int', drill: { kind: 'report', target: 'po_status' } },
      { id: 'received', title: ['Received this month', 'এ মাসে প্রাপ্ত'], value: grns.reduce((s, g) => s + Number(g.total || 0), 0), format: 'money', drill: { kind: 'entity', target: 'grns' } },
      { id: 'issued', title: ['Issued this month', 'এ মাসে ইস্যু'], value: issues.reduce((s, g) => s + Number(g.total || 0), 0), format: 'money', drill: { kind: 'report', target: 'material_consumption' } }
    ],
    charts: [{ id: 'issues', title: ['Material issued by project (this month)', 'প্রকল্পভিত্তিক ইস্যু (এ মাস)'], type: 'bar', data: projects.map((p) => ({ project: p.name, value: issues.filter((i) => i.project_id === p.id).reduce((s, i) => s + Number(i.total || 0), 0) })), x: 'project', series: [{ key: 'value', label: ['Value', 'মূল্য'] }], format: 'money', drill: { kind: 'report', target: 'material_consumption' } }],
    lists: [
      { id: 'low', title: ['Low stock', 'কম স্টক'], rows: low.map((m) => ({ id: m.id, name: m.name, balance: Number(m.qi) - Number(m.qo), reorder: m.reorder_level, uom: m.uom })), columns: [{ key: 'name', label: 'Item' }, { key: 'balance', label: 'Balance', type: 'number' }, { key: 'reorder', label: 'Reorder at', type: 'number' }, { key: 'uom', label: 'Unit' }], drill: { entity: 'items', idField: 'id' } },
      { id: 'pos', title: ['Pending POs', 'অপেক্ষমাণ PO'], rows: pendingPo.slice(0, 10), columns: [{ key: 'code', label: 'PO' }, { key: 'delivery_date', label: 'Delivery', type: 'date' }, { key: 'total', label: 'Value', type: 'money' }], drill: { entity: 'purchase_orders', idField: 'id' } }
    ],
    alerts: await alerts(q, ctx)
  }
}
