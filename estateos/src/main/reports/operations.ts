import type { Row } from '@shared/ipc'
import { todayISO, addMonths, addDays, daysBetween } from '@shared/bd'
import { E } from '../core/errors'
import { base, C, P, result, period, nameMap, monthKey, type ReportDef } from './util'

const outOf = (i: Row) => Number(i.amount) - Number(i.paid || 0) - Number(i.waived || 0)

export const salesReports: ReportDef[] = [
  {
    id: 'sales_summary',
    module: 'sales',
    group: 'Sales',
    title: ['Sales summary by project', 'প্রকল্পভিত্তিক বিক্রয় সারাংশ'],
    params: [P.from('2000-01-01'), P.to()],
    async run(q, ctx, p) {
      const bk = (await base(q, ctx, 'bookings').selectAll().where('status', 'in', ['active', 'completed', 'handed_over']).where('booking_date', '>=', p.from).where('booking_date', '<=', p.to).execute()) as Row[]
      const units = (await base(q, ctx, 'units').select(['id', 'size_sft']).execute()) as Row[]
      const sft = new Map(units.map((u) => [u.id, Number(u.size_sft || 0)]))
      const names = await nameMap(q, ctx, 'projects', bk.map((b) => b.project_id))
      const by = new Map<string, Row>()
      for (const b of bk) {
        const r = by.get(b.project_id) ?? { project: names.get(b.project_id), units: 0, sft: 0, value: 0, discount: 0, collected: 0, due: 0 }
        r.units++
        r.sft += sft.get(b.unit_id) ?? 0
        r.value += Number(b.net_price)
        r.discount += Number(b.discount || 0)
        r.collected += Number(b.paid_total || 0)
        r.due += Number(b.due_total || 0)
        by.set(b.project_id, r)
      }
      const rows = [...by.values()].map((r): Row => ({ ...r, avg_rate: r.sft ? Math.round(r.value / r.sft) : 0 }))
      return result('Sales summary', [C.t('project', 'Project', 220), C.i('units', 'Units', true), C.n('sft', 'Area (sft)', true), C.m('value', 'Sales value'), C.m('avg_rate', 'Avg rate / sft', false), C.m('discount', 'Discount'), C.m('collected', 'Collected'), C.m('due', 'Balance')], rows, { subtitle: period(p), chart: { type: 'bar', x: 'project', series: [{ key: 'value', label: 'Sales' }, { key: 'collected', label: 'Collected' }] } })
    }
  },
  {
    id: 'collection_report',
    module: 'sales',
    group: 'Collections',
    title: ['Collection report', 'কালেকশন রিপোর্ট'],
    params: [P.from(), P.to(), P.project(), P.enumOf('method', ['cash', 'cheque', 'bank_transfer', 'bkash', 'nagad', 'rocket', 'card', 'pay_order'], 'Method', 'পদ্ধতি')],
    async run(q, ctx, p) {
      let qb = base(q, ctx, 'receipts', 'r')
        .innerJoin('customers as c', 'c.id', 'r.customer_id')
        .leftJoin('bookings as b', 'b.id', 'r.booking_id')
        .select(['r.id', 'r.date', 'r.code', 'c.name as customer', 'b.code as booking', 'b.project_id', 'r.method', 'r.cheque_no', 'r.trx_id', 'r.amount', 'r.status'])
        .where('r.status', '=', 'posted')
        .where('r.date', '>=', p.from)
        .where('r.date', '<=', p.to)
        .orderBy('r.date')
      if (p.project_id) qb = qb.where('b.project_id', '=', p.project_id)
      if (p.method) qb = qb.where('r.method', '=', p.method)
      const rows = ((await qb.execute()) as Row[]).map((r): Row => ({ ...r, amount: Number(r.amount), ref: r.cheque_no ?? r.trx_id ?? '' }))
      const names = await nameMap(q, ctx, 'projects', rows.map((r) => r.project_id))
      return result('Collection report', [C.d('date', 'Date'), C.t('code', 'Receipt', 120), C.t('customer', 'Customer', 200), C.t('booking', 'Booking', 120), C.t('project', 'Project', 160), C.t('method', 'Method', 100), C.t('ref', 'Cheque / Trx ID', 130), C.m('amount', 'Amount')], rows.map((r): Row => ({ ...r, project: names.get(r.project_id) ?? '' })), { subtitle: period(p), drill: { entity: 'receipts', idField: 'id' } })
    }
  },
  {
    id: 'daily_collection',
    module: 'sales',
    group: 'Collections',
    title: ['Daily collection summary', 'দৈনিক কালেকশন সারাংশ'],
    params: [P.from(), P.to()],
    async run(q, ctx, p) {
      const rs = (await base(q, ctx, 'receipts').select(['date', 'method', 'amount']).where('status', '=', 'posted').where('date', '>=', p.from).where('date', '<=', p.to).execute()) as Row[]
      const by = new Map<string, Row>()
      for (const r of rs) {
        const x = by.get(r.date) ?? { date: r.date, cash: 0, cheque: 0, bank: 0, mfs: 0, total: 0, count: 0 }
        const a = Number(r.amount)
        if (r.method === 'cash') x.cash += a
        else if (r.method === 'cheque' || r.method === 'pay_order') x.cheque += a
        else if (['bkash', 'nagad', 'rocket'].includes(r.method)) x.mfs += a
        else x.bank += a
        x.total += a
        x.count++
        by.set(r.date, x)
      }
      const rows = [...by.values()].sort((a, b) => a.date.localeCompare(b.date))
      return result('Daily collection summary', [C.d('date', 'Date'), C.i('count', 'Receipts', true), C.m('cash', 'Cash'), C.m('cheque', 'Cheque / PO'), C.m('bank', 'Bank / card'), C.m('mfs', 'bKash / Nagad / Rocket'), C.m('total', 'Total')], rows, { subtitle: period(p), chart: { type: 'bar', x: 'date', series: [{ key: 'total', label: 'Total' }] } })
    }
  },
  {
    id: 'dues_overdue',
    module: 'sales',
    group: 'Collections',
    title: ['Dues & overdue by booking', 'বুকিংভিত্তিক বকেয়া'],
    params: [P.asOf(), P.project()],
    async run(q, ctx, p) {
      let bq = base(q, ctx, 'bookings', 'b').innerJoin('customers as c', 'c.id', 'b.customer_id').innerJoin('units as u', 'u.id', 'b.unit_id').select(['b.id', 'b.code', 'b.net_price', 'b.paid_total', 'c.name as customer', 'c.mobile', 'u.code as unit']).where('b.status', 'in', ['active', 'completed'])
      if (p.project_id) bq = bq.where('b.project_id', '=', p.project_id)
      const bks = (await bq.execute()) as Row[]
      const inst = (await base(q, ctx, 'installments').select(['booking_id', 'due_date', 'amount', 'paid', 'waived', 'status']).where('booking_id', 'in', bks.length ? bks.map((b) => b.id) : ['-']).execute()) as Row[]
      const rows = bks.map((b) => {
        const mine = inst.filter((i) => i.booking_id === b.id)
        const dueTill = mine.filter((i) => i.due_date && i.due_date <= p.as_of && i.status !== 'pending_milestone').reduce((s, i) => s + Number(i.amount) - Number(i.waived || 0), 0)
        const paid = mine.reduce((s, i) => s + Number(i.paid || 0), 0)
        const overdue = Math.max(0, dueTill - paid)
        const oldest = mine.filter((i) => i.due_date && i.due_date <= p.as_of && outOf(i) > 0).sort((a, z) => a.due_date.localeCompare(z.due_date))[0]
        return { id: b.id, code: b.code, customer: b.customer, mobile: b.mobile, unit: b.unit, net_price: Number(b.net_price), due_till: dueTill, paid, overdue, days: oldest ? daysBetween(oldest.due_date, p.as_of) : 0, balance: Number(b.net_price) - paid }
      })
      rows.sort((a, b) => b.overdue - a.overdue)
      return result('Dues & overdue', [C.t('code', 'Booking', 120), C.t('customer', 'Customer', 200), C.t('mobile', 'Mobile', 130), C.t('unit', 'Unit', 80), C.m('net_price', 'Price'), C.m('due_till', 'Due to date'), C.m('paid', 'Paid'), C.m('overdue', 'Overdue'), C.i('days', 'Days late'), C.m('balance', 'Total balance')], rows, { subtitle: period(p), drill: { entity: 'bookings', idField: 'id' } })
    }
  },
  {
    id: 'installment_due_list',
    module: 'sales',
    group: 'Collections',
    title: ['Upcoming installments (reminder list)', 'আসন্ন কিস্তি (রিমাইন্ডার তালিকা)'],
    params: [P.from(todayISO()), { name: 'to', label: ['To', 'পর্যন্ত'], type: 'date', default: addDays(todayISO(), 30), required: true }, P.project()],
    async run(q, ctx, p) {
      let qb = base(q, ctx, 'installments', 'i').innerJoin('bookings as b', 'b.id', 'i.booking_id').innerJoin('customers as c', 'c.id', 'b.customer_id').innerJoin('units as u', 'u.id', 'b.unit_id').select(['b.id as booking_id', 'b.code', 'c.name as customer', 'c.mobile', 'u.code as unit', 'i.title', 'i.due_date', 'i.amount', 'i.paid', 'i.waived']).where('b.status', '=', 'active').where('b.deleted_at', 'is', null).where('i.status', 'in', ['due', 'partial']).where('i.due_date', '>=', p.from).where('i.due_date', '<=', p.to).orderBy('i.due_date')
      if (p.project_id) qb = qb.where('b.project_id', '=', p.project_id)
      const rows = ((await qb.execute()) as Row[]).map((r): Row => ({ ...r, outstanding: outOf(r) })).filter((r) => r.outstanding > 0)
      return result('Upcoming installments', [C.d('due_date', 'Due date'), C.t('code', 'Booking', 120), C.t('customer', 'Customer', 200), C.t('mobile', 'Mobile', 130), C.t('unit', 'Unit', 80), C.t('title', 'Installment', 180), C.m('outstanding', 'Amount due')], rows, { subtitle: period(p), drill: { entity: 'bookings', idField: 'booking_id' } })
    }
  },
  {
    id: 'unit_inventory_status',
    module: 'sales',
    group: 'Inventory & pricing',
    title: ['Unit inventory status', 'ইউনিট ইনভেন্টরি অবস্থা'],
    params: [P.project()],
    async run(q, ctx, p) {
      let qb = base(q, ctx, 'units').select(['project_id', 'status', 'size_sft', 'total_price'])
      if (p.project_id) qb = qb.where('project_id', '=', p.project_id)
      const units = (await qb.execute()) as Row[]
      const names = await nameMap(q, ctx, 'projects', units.map((u) => u.project_id))
      const by = new Map<string, Row>()
      for (const u of units) {
        const k = `${u.project_id}|${u.status}`
        const r = by.get(k) ?? { project: names.get(u.project_id), status: u.status, count: 0, sft: 0, value: 0 }
        r.count++
        r.sft += Number(u.size_sft || 0)
        r.value += Number(u.total_price || 0)
        by.set(k, r)
      }
      return result('Unit inventory status', [C.t('project', 'Project', 220), C.t('status', 'Status', 120), C.i('count', 'Units', true), C.n('sft', 'Area (sft)', true), C.m('value', 'List value')], [...by.values()].sort((a, b) => String(a.project).localeCompare(String(b.project))), { chart: { type: 'pie', x: 'status', series: [{ key: 'count', label: 'Units' }] } })
    }
  },
  {
    id: 'price_list',
    module: 'sales',
    group: 'Inventory & pricing',
    title: ['Price list (available units)', 'মূল্য তালিকা (খালি ইউনিট)'],
    params: [P.project(true)],
    async run(q, ctx, p) {
      if (!p.project_id) throw E.validation('Choose a project.')
      const rows = ((await base(q, ctx, 'units').selectAll().where('project_id', '=', p.project_id).where('status', 'in', ['available', 'hold']).orderBy('code').execute()) as Row[]).map((u): Row => ({ ...u, size_sft: Number(u.size_sft), effective_rate: Number(u.effective_rate), total_price: Number(u.total_price) }))
      return result('Price list', [C.t('code', 'Unit', 90), C.i('floor', 'Floor'), C.t('type', 'Type', 90), C.n('size_sft', 'Size (sft)'), C.i('bedrooms', 'Beds'), C.t('facing', 'Facing', 100), C.m('effective_rate', 'Rate / sft', false), C.m('parking_charge', 'Parking', false), C.m('total_price', 'Total price'), C.t('status', 'Status', 90)], rows, { drill: { entity: 'units', idField: 'id' } })
    }
  },
  {
    id: 'unsold_inventory',
    module: 'sales',
    group: 'Inventory & pricing',
    title: ['Unsold inventory value', 'অবিক্রীত ইনভেন্টরি মূল্য'],
    params: [],
    async run(q, ctx) {
      const units = (await base(q, ctx, 'units').select(['project_id', 'type', 'size_sft', 'total_price']).where('status', 'in', ['available', 'hold']).execute()) as Row[]
      const names = await nameMap(q, ctx, 'projects', units.map((u) => u.project_id))
      const by = new Map<string, Row>()
      for (const u of units) {
        const k = `${u.project_id}|${u.type}`
        const r = by.get(k) ?? { project: names.get(u.project_id), type: u.type, count: 0, sft: 0, value: 0 }
        r.count++
        r.sft += Number(u.size_sft || 0)
        r.value += Number(u.total_price || 0)
        by.set(k, r)
      }
      return result('Unsold inventory value', [C.t('project', 'Project', 220), C.t('type', 'Type', 100), C.i('count', 'Units', true), C.n('sft', 'Area (sft)', true), C.m('value', 'Value at list price')], [...by.values()])
    }
  },
  {
    id: 'sales_velocity',
    module: 'sales',
    group: 'Sales',
    title: ['Sales velocity (monthly bookings)', 'মাসিক বিক্রয় গতি'],
    params: [P.int('months', 'Months', 'মাস', 12), P.project()],
    async run(q, ctx, p) {
      const n = Math.min(60, Number(p.months) || 12)
      const start = addMonths(todayISO().slice(0, 7) + '-01', -(n - 1))
      let qb = base(q, ctx, 'bookings').select(['booking_date', 'net_price']).where('status', 'in', ['active', 'completed', 'handed_over']).where('booking_date', '>=', start)
      if (p.project_id) qb = qb.where('project_id', '=', p.project_id)
      const bk = (await qb.execute()) as Row[]
      let rq = base(q, ctx, 'receipts', 'r').leftJoin('bookings as b', 'b.id', 'r.booking_id').select(['r.date', 'r.amount']).where('r.status', '=', 'posted').where('r.date', '>=', start)
      if (p.project_id) rq = rq.where('b.project_id', '=', p.project_id)
      const rc = (await rq.execute()) as Row[]
      const rows = Array.from({ length: n }, (_, i) => {
        const k = addMonths(start, i).slice(0, 7)
        const b = bk.filter((x) => monthKey(x.booking_date) === k)
        return { month: k, bookings: b.length, value: b.reduce((s, x) => s + Number(x.net_price), 0), collections: rc.filter((x) => monthKey(x.date) === k).reduce((s, x) => s + Number(x.amount), 0) }
      })
      return result('Sales velocity', [C.t('month', 'Month', 100), C.i('bookings', 'Bookings', true), C.m('value', 'Sales value'), C.m('collections', 'Collections')], rows, { chart: { type: 'line', x: 'month', series: [{ key: 'value', label: 'Sales' }, { key: 'collections', label: 'Collections' }] } })
    }
  },
  {
    id: 'sales_by_executive',
    module: 'sales',
    group: 'Sales',
    title: ['Sales by executive', 'বিক্রয় কর্মকর্তাভিত্তিক বিক্রয়'],
    params: [P.from('2000-01-01'), P.to()],
    async run(q, ctx, p) {
      const bk = (await base(q, ctx, 'bookings').select(['sales_person_id', 'net_price', 'paid_total']).where('status', 'in', ['active', 'completed', 'handed_over']).where('booking_date', '>=', p.from).where('booking_date', '<=', p.to).execute()) as Row[]
      const names = await nameMap(q, ctx, 'users', bk.map((b) => b.sales_person_id), 'full_name')
      const by = new Map<string, Row>()
      for (const b of bk) {
        const k = b.sales_person_id ?? '-'
        const r = by.get(k) ?? { executive: names.get(b.sales_person_id) ?? 'Unassigned', bookings: 0, value: 0, collected: 0 }
        r.bookings++
        r.value += Number(b.net_price)
        r.collected += Number(b.paid_total || 0)
        by.set(k, r)
      }
      return result('Sales by executive', [C.t('executive', 'Executive', 220), C.i('bookings', 'Bookings', true), C.m('value', 'Sales value'), C.m('collected', 'Collected')], [...by.values()].sort((a, b) => b.value - a.value), { subtitle: period(p), chart: { type: 'bar', x: 'executive', series: [{ key: 'value', label: 'Sales' }] } })
    }
  },
  {
    id: 'lead_pipeline',
    module: 'crm',
    group: 'CRM',
    title: ['Lead pipeline by stage & source', 'পর্যায় ও উৎসভিত্তিক লিড'],
    params: [P.project()],
    async run(q, ctx, p) {
      let qb = base(q, ctx, 'leads').select(['stage', 'source', 'budget'])
      if (p.project_id) qb = qb.where('project_id', '=', p.project_id)
      const leads = (await qb.execute()) as Row[]
      const stages = ['new', 'contacted', 'site_visit', 'negotiation', 'booked', 'lost']
      const sources = [...new Set(leads.map((l) => l.source))]
      const rows = sources.map((s) => {
        const r: Row = { source: s, total: 0 }
        for (const st of stages) {
          r[st] = leads.filter((l) => l.source === s && l.stage === st).length
          r.total += r[st]
        }
        r.conversion = r.total ? (r.booked * 100) / r.total : 0
        return r
      })
      return result('Lead pipeline', [C.t('source', 'Source', 140), ...stages.map((s) => C.i(s, s.replace('_', ' '), true)), C.i('total', 'Total', true), C.p('conversion', 'Conversion %')], rows, { chart: { type: 'bar', x: 'source', series: [{ key: 'total', label: 'Leads' }, { key: 'booked', label: 'Booked' }] } })
    }
  },
  {
    id: 'followup_due',
    module: 'crm',
    group: 'CRM',
    title: ['Follow-ups due', 'নির্ধারিত ফলো-আপ'],
    params: [P.asOf()],
    async run(q, ctx, p) {
      const rows = (await base(q, ctx, 'leads').selectAll().where('next_followup', '<=', p.as_of).where('stage', 'not in', ['booked', 'lost']).orderBy('next_followup').execute()) as Row[]
      const users = await nameMap(q, ctx, 'users', rows.map((r) => r.assigned_to), 'full_name')
      return result('Follow-ups due', [C.d('next_followup', 'Follow-up'), C.t('code', 'Lead', 100), C.t('name', 'Name', 180), C.t('mobile', 'Mobile', 130), C.t('stage', 'Stage', 100), C.t('source', 'Source', 100), C.t('owner', 'Assigned to', 150)], rows.map((r): Row => ({ ...r, owner: users.get(r.assigned_to) ?? '' })), { drill: { entity: 'leads', idField: 'id' } })
    }
  },
  {
    id: 'booking_status',
    module: 'sales',
    group: 'Sales',
    title: ['Booking collection status', 'বুকিং কালেকশন অবস্থা'],
    params: [P.project()],
    async run(q, ctx, p) {
      let qb = base(q, ctx, 'bookings', 'b').innerJoin('customers as c', 'c.id', 'b.customer_id').innerJoin('units as u', 'u.id', 'b.unit_id').select(['b.id', 'b.code', 'b.booking_date', 'b.status', 'b.net_price', 'b.paid_total', 'b.due_total', 'c.name as customer', 'u.code as unit']).orderBy('b.booking_date', 'desc')
      if (p.project_id) qb = qb.where('b.project_id', '=', p.project_id)
      const rows = ((await qb.execute()) as Row[]).map((r): Row => ({ ...r, net_price: Number(r.net_price), paid_total: Number(r.paid_total || 0), due_total: Number(r.due_total || 0), pct: Number(r.net_price) ? (Number(r.paid_total || 0) * 100) / Number(r.net_price) : 0 }))
      return result('Booking collection status', [C.t('code', 'Booking', 120), C.d('booking_date', 'Date'), C.t('customer', 'Customer', 200), C.t('unit', 'Unit', 80), C.t('status', 'Status', 100), C.m('net_price', 'Price'), C.m('paid_total', 'Paid'), C.m('due_total', 'Balance'), C.p('pct', '% paid')], rows, { drill: { entity: 'bookings', idField: 'id' } })
    }
  },
  {
    id: 'cancellation_report',
    module: 'sales',
    group: 'Sales',
    title: ['Cancellations & refunds', 'বাতিল ও ফেরত'],
    params: [P.from('2000-01-01'), P.to()],
    async run(q, ctx, p) {
      const rows = ((await base(q, ctx, 'cancellations', 'x').innerJoin('bookings as b', 'b.id', 'x.booking_id').innerJoin('customers as c', 'c.id', 'x.customer_id').select(['x.id', 'x.code', 'x.date', 'b.code as booking', 'c.name as customer', 'x.reason', 'x.total_paid', 'x.deduction_amount', 'x.refund_amount', 'x.status']).where('x.date', '>=', p.from).where('x.date', '<=', p.to).execute()) as Row[]).map((r): Row => ({ ...r, total_paid: Number(r.total_paid || 0), deduction_amount: Number(r.deduction_amount || 0), refund_amount: Number(r.refund_amount || 0) }))
      return result('Cancellations & refunds', [C.t('code', 'No.', 110), C.d('date', 'Date'), C.t('booking', 'Booking', 110), C.t('customer', 'Customer', 180), C.t('reason', 'Reason', 200), C.m('total_paid', 'Received'), C.m('deduction_amount', 'Deduction'), C.m('refund_amount', 'Refund'), C.t('status', 'Status', 90)], rows, { subtitle: period(p), drill: { entity: 'cancellations', idField: 'id' } })
    }
  },
  {
    id: 'landowner_allocation',
    module: 'land',
    group: 'Land',
    title: ['Landowner allocation & payments', 'জমির মালিক বরাদ্দ ও পেমেন্ট'],
    params: [P.project()],
    async run(q, ctx, p) {
      let qb = base(q, ctx, 'landowner_agreements', 'a').innerJoin('landowners as l', 'l.id', 'a.landowner_id').select(['a.id', 'a.code', 'a.project_id', 'l.name as landowner', 'a.land_area_katha', 'a.developer_share_pct', 'a.landowner_share_pct', 'a.flats_count', 'a.signing_money', 'a.paid_total'])
      if (p.project_id) qb = qb.where('a.project_id', '=', p.project_id)
      const ag = (await qb.execute()) as Row[]
      const units = (await base(q, ctx, 'units').select(['landowner_agreement_id', 'size_sft']).where('status', '=', 'landowner').execute()) as Row[]
      const names = await nameMap(q, ctx, 'projects', ag.map((a) => a.project_id))
      const rows = ag.map((a) => {
        const u = units.filter((x) => x.landowner_agreement_id === a.id)
        return { ...a, project: names.get(a.project_id), allocated: u.length, allocated_sft: u.reduce((s, x) => s + Number(x.size_sft || 0), 0), signing_money: Number(a.signing_money || 0), paid_total: Number(a.paid_total || 0) }
      })
      return result('Landowner allocation', [C.t('code', 'Agreement', 110), C.t('project', 'Project', 180), C.t('landowner', 'Landowner', 180), C.n('land_area_katha', 'Land (katha)'), C.p('landowner_share_pct', 'Owner share %'), C.i('flats_count', 'Flats agreed'), C.i('allocated', 'Flats allocated'), C.n('allocated_sft', 'Allocated sft'), C.m('signing_money', 'Signing money'), C.m('paid_total', 'Paid to date')], rows, { drill: { entity: 'landowner_agreements', idField: 'id' } })
    }
  },
  {
    id: 'permit_status',
    module: 'project',
    group: 'Projects',
    title: ['Approvals & permits status', 'অনুমোদন ও পারমিট অবস্থা'],
    params: [P.project()],
    async run(q, ctx, p) {
      let qb = base(q, ctx, 'permits').selectAll().orderBy('expiry_date')
      if (p.project_id) qb = qb.where('project_id', '=', p.project_id)
      const rows = (await qb.execute()) as Row[]
      const names = await nameMap(q, ctx, 'projects', rows.map((r) => r.project_id))
      const today = todayISO()
      return result('Approvals & permits', [C.t('project', 'Project', 180), C.t('authority', 'Authority', 120), C.t('permit_type', 'Permit', 220), C.t('ref_no', 'Ref.', 110), C.t('status', 'Status', 100), C.d('approval_date', 'Approved'), C.d('expiry_date', 'Expires'), C.i('days_left', 'Days left'), C.m('fee', 'Fee')], rows.map((r): Row => ({ ...r, project: names.get(r.project_id), fee: Number(r.fee || 0), days_left: r.expiry_date ? daysBetween(today, r.expiry_date) : null })), { drill: { entity: 'permits', idField: 'id' } })
    }
  }
]

export const opsReports: ReportDef[] = [
  {
    id: 'stock_balance',
    module: 'inventory',
    group: 'Inventory',
    title: ['Stock balance', 'স্টক ব্যালেন্স'],
    params: [P.ref('store_id', 'stores', 'Store', 'স্টোর'), P.asOf()],
    async run(q, ctx, p) {
      let qb = base(q, ctx, 'stock_moves', 'm').innerJoin('items as i', 'i.id', 'm.item_id').innerJoin('stores as s', 's.id', 'm.store_id').select((eb: any) => ['i.id', 'i.code', 'i.name', 'i.uom', 'i.reorder_level', 's.name as store', eb.fn.sum('m.qty_in').as('qi'), eb.fn.sum('m.qty_out').as('qo'), eb.fn.sum('m.value').as('v')]).where('m.date', '<=', p.as_of).groupBy(['i.id', 'i.code', 'i.name', 'i.uom', 'i.reorder_level', 's.name'])
      if (p.store_id) qb = qb.where('m.store_id', '=', p.store_id)
      const rows = ((await qb.execute()) as Row[]).map((r) => {
        const qty = Math.round((Number(r.qi) - Number(r.qo)) * 1000) / 1000
        return { id: r.id, code: r.code, name: r.name, store: r.store, uom: r.uom, qty_in: Number(r.qi), qty_out: Number(r.qo), qty, value: Number(r.v), avg: qty > 0 ? Math.round(Number(r.v) / qty) : 0, low: Number(r.reorder_level || 0) > 0 && qty <= Number(r.reorder_level) ? 'LOW' : '' }
      })
      return result('Stock balance', [C.t('code', 'Code', 90), C.t('name', 'Item', 200), C.t('store', 'Store', 150), C.t('uom', 'Unit', 60), C.n('qty_in', 'Received'), C.n('qty_out', 'Issued'), C.n('qty', 'Balance'), C.m('avg', 'Avg cost', false), C.m('value', 'Value'), C.t('low', 'Alert', 60)], rows, { subtitle: period(p), drill: { entity: 'items', idField: 'id' } })
    }
  },
  {
    id: 'stock_ledger_item',
    module: 'inventory',
    group: 'Inventory',
    title: ['Item stock ledger', 'আইটেম স্টক লেজার'],
    params: [P.ref('item_id', 'items', 'Item', 'আইটেম', true), P.ref('store_id', 'stores', 'Store', 'স্টোর'), P.from(), P.to()],
    async run(q, ctx, p) {
      if (!p.item_id) throw E.validation('Choose an item.')
      let qb = base(q, ctx, 'stock_moves', 'm').innerJoin('stores as s', 's.id', 'm.store_id').select(['m.date', 'm.source_code', 'm.source_entity', 's.name as store', 'm.qty_in', 'm.qty_out', 'm.rate', 'm.value']).where('m.item_id', '=', p.item_id).where('m.date', '<=', p.to).orderBy('m.date').orderBy('m.created_at')
      if (p.store_id) qb = qb.where('m.store_id', '=', p.store_id)
      const all = (await qb.execute()) as Row[]
      let bal = 0
      let val = 0
      const rows: Row[] = []
      for (const m of all) {
        bal += Number(m.qty_in) - Number(m.qty_out)
        val += Number(m.value)
        if (m.date < p.from) continue
        if (!rows.length) rows.push({ date: p.from, source_code: 'Opening', balance: bal - Number(m.qty_in) + Number(m.qty_out), value_bal: val - Number(m.value) })
        rows.push({ ...m, qty_in: Number(m.qty_in), qty_out: Number(m.qty_out), rate: Number(m.rate), balance: Math.round(bal * 1000) / 1000, value_bal: val })
      }
      return result('Item stock ledger', [C.d('date', 'Date'), C.t('source_code', 'Document', 120), C.t('source_entity', 'Type', 120), C.t('store', 'Store', 140), C.n('qty_in', 'In', true), C.n('qty_out', 'Out', true), C.m('rate', 'Rate', false), C.n('balance', 'Balance'), C.m('value_bal', 'Value', false)], rows, { subtitle: period(p) })
    }
  },
  {
    id: 'material_consumption',
    module: 'inventory',
    group: 'Inventory',
    title: ['Material consumption by project', 'প্রকল্পভিত্তিক মালামাল ব্যবহার'],
    params: [P.project(), P.from(), P.to()],
    async run(q, ctx, p) {
      let qb = base(q, ctx, 'stock_moves', 'm').innerJoin('items as i', 'i.id', 'm.item_id').select((eb: any) => ['m.project_id', 'i.name', 'i.uom', eb.fn.sum('m.qty_out').as('qty'), eb.fn.sum('m.value').as('v')]).where('m.source_entity', '=', 'material_issues').where('m.date', '>=', p.from).where('m.date', '<=', p.to).groupBy(['m.project_id', 'i.name', 'i.uom'])
      if (p.project_id) qb = qb.where('m.project_id', '=', p.project_id)
      const rows = (await qb.execute()) as Row[]
      const names = await nameMap(q, ctx, 'projects', rows.map((r) => r.project_id))
      return result('Material consumption', [C.t('project', 'Project', 200), C.t('name', 'Item', 200), C.t('uom', 'Unit', 60), C.n('qty', 'Qty issued', true), C.m('value', 'Cost')], rows.map((r) => ({ project: names.get(r.project_id), name: r.name, uom: r.uom, qty: Number(r.qty), value: -Number(r.v) })), { subtitle: period(p) })
    }
  },
  {
    id: 'purchase_register',
    module: 'procurement',
    group: 'Procurement',
    title: ['Purchase register', 'ক্রয় রেজিস্টার'],
    params: [P.from(), P.to(), P.ref('vendor_id', 'vendors', 'Vendor', 'সরবরাহকারী'), P.project()],
    async run(q, ctx, p) {
      let qb = base(q, ctx, 'purchase_bills', 'b').innerJoin('vendors as v', 'v.id', 'b.vendor_id').select(['b.id', 'b.date', 'b.code', 'b.bill_no', 'v.name as vendor', 'b.subtotal', 'b.vat_amount', 'b.vds_amount', 'b.ait_amount', 'b.total', 'b.payable', 'b.paid_amount', 'b.status']).where('b.status', 'in', ['posted', 'partially_paid', 'paid']).where('b.date', '>=', p.from).where('b.date', '<=', p.to).orderBy('b.date')
      if (p.vendor_id) qb = qb.where('b.vendor_id', '=', p.vendor_id)
      if (p.project_id) qb = qb.where('b.project_id', '=', p.project_id)
      const rows = ((await qb.execute()) as Row[]).map((r): Row => ({ ...r, ...Object.fromEntries(['subtotal', 'vat_amount', 'vds_amount', 'ait_amount', 'total', 'payable', 'paid_amount'].map((k) => [k, Number(r[k] || 0)])) }))
      return result('Purchase register', [C.d('date', 'Date'), C.t('code', 'Bill', 110), C.t('bill_no', 'Vendor bill', 100), C.t('vendor', 'Vendor', 180), C.m('subtotal', 'Value'), C.m('vat_amount', 'VAT'), C.m('vds_amount', 'VDS'), C.m('ait_amount', 'AIT'), C.m('payable', 'Payable'), C.m('paid_amount', 'Paid')], rows, { subtitle: period(p), drill: { entity: 'purchase_bills', idField: 'id' } })
    }
  },
  {
    id: 'vendor_outstanding',
    module: 'procurement',
    group: 'Procurement',
    title: ['Vendor outstanding', 'সরবরাহকারী বকেয়া'],
    params: [],
    async run(q, ctx) {
      const bills = (await base(q, ctx, 'purchase_bills').select(['vendor_id', 'payable', 'paid_amount']).where('status', 'in', ['posted', 'partially_paid']).execute()) as Row[]
      const adv = (await base(q, ctx, 'vendor_payments').select(['vendor_id', 'amount']).where('status', '=', 'posted').where('bill_id', 'is', null).execute()) as Row[]
      const names = await nameMap(q, ctx, 'vendors', [...bills, ...adv].map((b) => b.vendor_id))
      const by = new Map<string, Row>()
      for (const b of bills) {
        const r = by.get(b.vendor_id) ?? { vendor: names.get(b.vendor_id), bills: 0, payable: 0, paid: 0, advance: 0 }
        r.bills++
        r.payable += Number(b.payable)
        r.paid += Number(b.paid_amount || 0)
        by.set(b.vendor_id, r)
      }
      for (const a of adv) {
        const r = by.get(a.vendor_id) ?? { vendor: names.get(a.vendor_id), bills: 0, payable: 0, paid: 0, advance: 0 }
        r.advance += Number(a.amount)
        by.set(a.vendor_id, r)
      }
      const rows = [...by.values()].map((r): Row => ({ ...r, balance: r.payable - r.paid - r.advance })).sort((a, b) => b.balance - a.balance)
      return result('Vendor outstanding', [C.t('vendor', 'Vendor', 220), C.i('bills', 'Open bills', true), C.m('payable', 'Billed'), C.m('paid', 'Paid'), C.m('advance', 'On-account payments'), C.m('balance', 'Outstanding')], rows)
    }
  },
  {
    id: 'po_status',
    module: 'procurement',
    group: 'Procurement',
    title: ['Pending purchase orders', 'অপেক্ষমাণ ক্রয় আদেশ'],
    params: [P.project()],
    async run(q, ctx, p) {
      let qb = base(q, ctx, 'po_lines', 'l').innerJoin('purchase_orders as o', 'o.id', 'l.po_id').innerJoin('vendors as v', 'v.id', 'o.vendor_id').innerJoin('items as i', 'i.id', 'l.item_id').select(['o.id', 'o.code', 'o.date', 'o.delivery_date', 'v.name as vendor', 'i.name as item', 'i.uom', 'l.qty', 'l.received_qty', 'l.rate']).where('o.deleted_at', 'is', null).where('o.status', 'in', ['approved', 'partially_received'])
      if (p.project_id) qb = qb.where('o.project_id', '=', p.project_id)
      const rows = ((await qb.execute()) as Row[]).map((r): Row => ({ ...r, pending: Number(r.qty) - Number(r.received_qty || 0), value: Math.round((Number(r.qty) - Number(r.received_qty || 0)) * Number(r.rate)), late: r.delivery_date && r.delivery_date < todayISO() ? 'LATE' : '' })).filter((r) => r.pending > 0)
      return result('Pending purchase orders', [C.t('code', 'PO', 110), C.d('date', 'Date'), C.d('delivery_date', 'Delivery'), C.t('vendor', 'Vendor', 170), C.t('item', 'Item', 170), C.t('uom', 'Unit', 60), C.n('qty', 'Ordered'), C.n('received_qty', 'Received'), C.n('pending', 'Pending'), C.m('value', 'Pending value'), C.t('late', '', 50)], rows, { drill: { entity: 'purchase_orders', idField: 'id' } })
    }
  },
  {
    id: 'comparative_statement',
    module: 'procurement',
    group: 'Procurement',
    title: ['Comparative statement', 'তুলনামূলক বিবরণী'],
    params: [P.ref('quotation_id', 'quotations', 'Quotation', 'কোটেশন', true)],
    async run(q, ctx, p) {
      if (!p.quotation_id) throw E.validation('Choose a quotation.')
      const lines = (await base(q, ctx, 'quotation_lines', 'l').innerJoin('vendors as v', 'v.id', 'l.vendor_id').innerJoin('items as i', 'i.id', 'l.item_id').select(['i.name as item', 'i.uom', 'v.name as vendor', 'l.qty', 'l.rate', 'l.amount', 'l.selected', 'l.delivery_days']).where('l.quotation_id', '=', p.quotation_id).execute()) as Row[]
      const vendors = [...new Set(lines.map((l) => l.vendor))]
      const items = [...new Set(lines.map((l) => l.item))]
      const rows = items.map((it) => {
        const r: Row = { item: it, uom: lines.find((l) => l.item === it)?.uom, qty: Number(lines.find((l) => l.item === it)?.qty || 0) }
        let best = Infinity
        for (const v of vendors) {
          const l = lines.find((x) => x.item === it && x.vendor === v)
          r[v] = l ? Number(l.rate) : null
          if (l && Number(l.rate) < best) {
            best = Number(l.rate)
            r.lowest = v
          }
          if (l && Number(l.selected) === 1) r.selected = v
        }
        return r
      })
      return result('Comparative statement', [C.t('item', 'Item', 180), C.t('uom', 'Unit', 60), C.n('qty', 'Qty'), ...vendors.map((v) => C.m(v, v, false)), C.t('lowest', 'Lowest', 140), C.t('selected', 'Selected', 140)], rows)
    }
  },
  {
    id: 'wastage_report',
    module: 'inventory',
    group: 'Inventory',
    title: ['Wastage & adjustments', 'অপচয় ও সমন্বয়'],
    params: [P.from(), P.to()],
    async run(q, ctx, p) {
      const rows = ((await base(q, ctx, 'adjustment_lines', 'l').innerJoin('stock_adjustments as a', 'a.id', 'l.adjustment_id').innerJoin('items as i', 'i.id', 'l.item_id').select(['a.id', 'a.date', 'a.code', 'a.reason', 'i.name as item', 'i.uom', 'l.qty', 'l.amount']).where('a.deleted_at', 'is', null).where('a.status', '=', 'posted').where('a.date', '>=', p.from).where('a.date', '<=', p.to).orderBy('a.date').execute()) as Row[]).map((r): Row => ({ ...r, qty: Number(r.qty), amount: Number(r.amount) }))
      return result('Wastage & adjustments', [C.d('date', 'Date'), C.t('code', 'Doc', 110), C.t('reason', 'Reason', 130), C.t('item', 'Item', 200), C.t('uom', 'Unit', 60), C.n('qty', 'Qty (+/−)'), C.m('amount', 'Value')], rows, { subtitle: period(p), drill: { entity: 'stock_adjustments', idField: 'id' } })
    }
  },
  {
    id: 'boq_budget_vs_actual',
    module: 'construction',
    group: 'Construction',
    title: ['BOQ budget vs actual', 'BOQ বাজেট বনাম প্রকৃত'],
    params: [P.project(true)],
    async run(q, ctx, p) {
      if (!p.project_id) throw E.validation('Choose a project.')
      const rows = ((await base(q, ctx, 'boq_items').selectAll().where('project_id', '=', p.project_id).orderBy('sort_key').execute()) as Row[]).map((r) => {
        const amount = Number(r.amount || 0)
        const actual = Number(r.actual_cost || 0)
        return { id: r.id, code: r.code, description: (Number(r.is_group) ? '' : '   ') + r.description, unit: r.unit, quantity: Number(r.quantity || 0), executed_qty: Number(r.executed_qty || 0), rate: Number(r.rate || 0), amount, actual, variance: amount - actual, used: amount ? (actual * 100) / amount : 0, _group: Number(r.is_group) === 1 }
      })
      const top = rows.filter((r) => !rows.some((x) => x !== r && r.code.startsWith(x.code + '.')))
      const totalsRow = { amount: top.reduce((s, r) => s + r.amount, 0), actual: top.reduce((s, r) => s + r.actual, 0) }
      return { title: 'BOQ budget vs actual', columns: [C.t('code', 'Item', 70), C.t('description', 'Description', 320), C.t('unit', 'Unit', 60), C.n('quantity', 'BOQ qty'), C.n('executed_qty', 'Executed'), C.m('rate', 'Rate', false), C.m('amount', 'Budget', false), C.m('actual', 'Actual', false), C.m('variance', 'Variance', false), C.p('used', 'Used %')], rows, totals: { ...totalsRow, variance: totalsRow.amount - totalsRow.actual }, drill: { entity: 'boq_items', idField: 'id' } }
    }
  },
  {
    id: 'contractor_outstanding',
    module: 'construction',
    group: 'Construction',
    title: ['Contractor outstanding & retention', 'ঠিকাদার বকেয়া ও রিটেনশন'],
    params: [],
    async run(q, ctx) {
      const bills = (await base(q, ctx, 'ra_bills').select(['contractor_id', 'gross_amount', 'net_payable', 'paid_amount', 'retention_amount', 'status']).where('status', 'in', ['posted', 'partially_paid', 'paid']).execute()) as Row[]
      const pays = (await base(q, ctx, 'contractor_payments').select(['contractor_id', 'kind', 'amount']).where('status', '=', 'posted').execute()) as Row[]
      const names = await nameMap(q, ctx, 'contractors', [...bills, ...pays].map((b) => b.contractor_id))
      const by = new Map<string, Row>()
      const get = (id: string) => by.get(id) ?? { contractor: names.get(id), gross: 0, net: 0, paid: 0, retention: 0, retention_released: 0, advance: 0 }
      for (const b of bills) {
        const r = get(b.contractor_id)
        r.gross += Number(b.gross_amount)
        r.net += Number(b.net_payable)
        r.paid += Number(b.paid_amount || 0)
        r.retention += Number(b.retention_amount || 0)
        by.set(b.contractor_id, r)
      }
      for (const pmt of pays) {
        const r = get(pmt.contractor_id)
        if (pmt.kind === 'advance') r.advance += Number(pmt.amount)
        if (pmt.kind === 'retention_release') r.retention_released += Number(pmt.amount)
        by.set(pmt.contractor_id, r)
      }
      const rows = [...by.values()].map((r): Row => ({ ...r, outstanding: r.net - r.paid, retention_held: r.retention - r.retention_released }))
      return result('Contractor outstanding', [C.t('contractor', 'Contractor', 200), C.m('gross', 'Work billed'), C.m('net', 'Net payable'), C.m('paid', 'Paid'), C.m('outstanding', 'Outstanding'), C.m('retention_held', 'Retention held'), C.m('advance', 'Advances given')], rows)
    }
  },
  {
    id: 'work_order_status',
    module: 'construction',
    group: 'Construction',
    title: ['Work order progress', 'কার্যাদেশ অগ্রগতি'],
    params: [P.project()],
    async run(q, ctx, p) {
      let qb = base(q, ctx, 'work_orders', 'w').innerJoin('contractors as c', 'c.id', 'w.contractor_id').select(['w.id', 'w.code', 'w.title', 'c.name as contractor', 'w.contract_value', 'w.billed_total', 'w.status', 'w.end_date'])
      if (p.project_id) qb = qb.where('w.project_id', '=', p.project_id)
      const rows = ((await qb.execute()) as Row[]).map((r): Row => ({ ...r, contract_value: Number(r.contract_value || 0), billed_total: Number(r.billed_total || 0), pct: Number(r.contract_value) ? (Number(r.billed_total || 0) * 100) / Number(r.contract_value) : 0, remaining: Number(r.contract_value || 0) - Number(r.billed_total || 0) }))
      return result('Work order progress', [C.t('code', 'WO', 100), C.t('title', 'Work', 220), C.t('contractor', 'Contractor', 170), C.d('end_date', 'Completion'), C.t('status', 'Status', 100), C.m('contract_value', 'Contract'), C.m('billed_total', 'Billed'), C.m('remaining', 'Remaining'), C.p('pct', 'Billed %')], rows, { drill: { entity: 'work_orders', idField: 'id' } })
    }
  },
  {
    id: 'labor_summary',
    module: 'site',
    group: 'Site',
    title: ['Labour attendance & wages', 'শ্রমিক হাজিরা ও মজুরি'],
    params: [P.project(), P.from(), P.to()],
    async run(q, ctx, p) {
      let qb = base(q, ctx, 'labor_attendance', 'a').innerJoin('workers as w', 'w.id', 'a.worker_id').select(['w.id', 'w.name', 'w.trade', 'w.gang', 'a.status', 'a.ot_hours', 'a.wage']).where('a.date', '>=', p.from).where('a.date', '<=', p.to)
      if (p.project_id) qb = qb.where('a.project_id', '=', p.project_id)
      const att = (await qb.execute()) as Row[]
      const by = new Map<string, Row>()
      for (const a of att) {
        const r = by.get(a.id) ?? { name: a.name, trade: a.trade, gang: a.gang, present: 0, half: 0, absent: 0, ot: 0, wage: 0 }
        if (a.status === 'present') r.present++
        else if (a.status === 'half_day') r.half++
        else r.absent++
        r.ot += Number(a.ot_hours || 0)
        r.wage += Number(a.wage || 0)
        by.set(a.id, r)
      }
      return result('Labour attendance & wages', [C.t('name', 'Worker', 180), C.t('trade', 'Trade', 110), C.t('gang', 'Gang', 100), C.i('present', 'Present', true), C.i('half', 'Half days', true), C.i('absent', 'Absent', true), C.n('ot', 'OT hours', true), C.m('wage', 'Wages earned')], [...by.values()], { subtitle: period(p) })
    }
  },
  {
    id: 'dpr_summary',
    module: 'site',
    group: 'Site',
    title: ['Daily progress summary', 'দৈনিক অগ্রগতি সারাংশ'],
    params: [P.project(), P.from(), P.to()],
    async run(q, ctx, p) {
      let qb = base(q, ctx, 'dprs').selectAll().where('date', '>=', p.from).where('date', '<=', p.to).orderBy('date', 'desc')
      if (p.project_id) qb = qb.where('project_id', '=', p.project_id)
      const rows = ((await qb.execute()) as Row[]).map((r): Row => ({ ...r, manpower: Number(r.skilled || 0) + Number(r.unskilled || 0) }))
      return result('Daily progress summary', [C.d('date', 'Date'), C.t('code', 'DPR', 100), C.t('weather', 'Weather', 80), C.i('manpower', 'Manpower', false), C.t('work_done', 'Work done', 360), C.t('issues', 'Issues', 220)], rows, { subtitle: period(p), drill: { entity: 'dprs', idField: 'id' } })
    }
  },
  {
    id: 'snag_summary',
    module: 'site',
    group: 'Site',
    title: ['Snag list status', 'ত্রুটি তালিকার অবস্থা'],
    params: [P.project()],
    async run(q, ctx, p) {
      let qb = base(q, ctx, 'snags').selectAll().orderBy('raised_date', 'desc')
      if (p.project_id) qb = qb.where('project_id', '=', p.project_id)
      const rows = ((await qb.execute()) as Row[]).map((r): Row => ({ ...r, age: daysBetween(r.raised_date, r.closed_date ?? todayISO()) }))
      return result('Snag list', [C.d('raised_date', 'Raised'), C.t('location', 'Location', 120), C.t('description', 'Description', 260), C.t('category', 'Category', 100), C.t('severity', 'Severity', 90), C.t('assigned_to', 'Assigned', 130), C.t('status', 'Status', 90), C.i('age', 'Age (days)')], rows, { drill: { entity: 'snags', idField: 'id' } })
    }
  },
  {
    id: 'milestone_progress',
    module: 'site',
    group: 'Site',
    title: ['Milestones: planned vs actual', 'মাইলস্টোন: পরিকল্পিত বনাম প্রকৃত'],
    params: [P.project(true)],
    async run(q, ctx, p) {
      if (!p.project_id) throw E.validation('Choose a project.')
      const rows = ((await base(q, ctx, 'milestones').selectAll().where('project_id', '=', p.project_id).orderBy('sequence').execute()) as Row[]).map((m): Row => ({ ...m, progress_pct: Number(m.progress_pct || 0), delay: m.planned_end ? daysBetween(m.planned_end, m.actual_end ?? (Number(m.progress_pct) >= 100 ? m.planned_end : todayISO())) : 0 }))
      return result('Milestones: planned vs actual', [C.i('sequence', '#'), C.t('name', 'Milestone', 220), C.d('planned_start', 'Planned start'), C.d('planned_end', 'Planned finish'), C.d('actual_start', 'Actual start'), C.d('actual_end', 'Actual finish'), C.p('progress_pct', 'Progress'), C.i('delay', 'Delay (days)'), C.t('status', 'Status', 100)], rows.map((r): Row => ({ ...r, delay: Math.max(0, r.delay) })), { drill: { entity: 'milestones', idField: 'id' } })
    }
  },
  {
    id: 'floor_progress_matrix',
    module: 'site',
    group: 'Site',
    title: ['Floor-wise progress matrix', 'তলাভিত্তিক অগ্রগতি ম্যাট্রিক্স'],
    params: [P.ref('building_id', 'buildings', 'Building', 'ভবন', true)],
    async run(q, ctx, p) {
      if (!p.building_id) throw E.validation('Choose a building.')
      const fp = (await base(q, ctx, 'floor_progress').selectAll().where('building_id', '=', p.building_id).execute()) as Row[]
      const acts = ['foundation', 'structure', 'brickwork', 'plaster', 'electrical', 'plumbing', 'tiles', 'paint', 'doors_windows', 'finishing']
      const floors = [...new Set(fp.map((f) => Number(f.floor)))].sort((a, b) => b - a)
      const rows = floors.map((fl) => {
        const r: Row = { floor: fl }
        let s = 0
        for (const a of acts) {
          r[a] = Number(fp.find((x) => Number(x.floor) === fl && x.activity === a)?.progress_pct ?? 0)
          s += r[a]
        }
        r.overall = s / acts.length
        return r
      })
      return result('Floor-wise progress', [C.i('floor', 'Floor'), ...acts.map((a) => C.p(a, a.replace('_', ' '))), C.p('overall', 'Overall')], rows)
    }
  },
  {
    id: 'equipment_usage',
    module: 'site',
    group: 'Site',
    title: ['Equipment usage, fuel & cost', 'যন্ত্রপাতি ব্যবহার, জ্বালানি ও খরচ'],
    params: [P.from(), P.to()],
    async run(q, ctx, p) {
      const logs = (await base(q, ctx, 'equipment_logs', 'l').innerJoin('equipment as e', 'e.id', 'l.equipment_id').select(['e.id', 'e.name', 'e.type', 'l.kind', 'l.hours', 'l.fuel_litres', 'l.cost']).where('l.date', '>=', p.from).where('l.date', '<=', p.to).execute()) as Row[]
      const by = new Map<string, Row>()
      for (const l of logs) {
        const r = by.get(l.id) ?? { name: l.name, type: l.type, hours: 0, fuel: 0, maintenance: 0, cost: 0, breakdowns: 0 }
        r.hours += Number(l.hours || 0)
        r.fuel += Number(l.fuel_litres || 0)
        r.cost += Number(l.cost || 0)
        if (l.kind === 'maintenance') r.maintenance += Number(l.cost || 0)
        if (l.kind === 'breakdown') r.breakdowns++
        by.set(l.id, r)
      }
      return result('Equipment usage', [C.t('name', 'Equipment', 200), C.t('type', 'Type', 110), C.n('hours', 'Hours', true), C.n('fuel', 'Fuel (L)', true), C.i('breakdowns', 'Breakdowns', true), C.m('maintenance', 'Maintenance'), C.m('cost', 'Total cost')], [...by.values()], { subtitle: period(p) })
    }
  },
  {
    id: 'quality_tests',
    module: 'site',
    group: 'Site',
    title: ['Quality test results', 'মান পরীক্ষার ফলাফল'],
    params: [P.project(), P.from('2000-01-01'), P.to()],
    async run(q, ctx, p) {
      let qb = base(q, ctx, 'quality_tests').selectAll().where('date', '>=', p.from).where('date', '<=', p.to).orderBy('date', 'desc')
      if (p.project_id) qb = qb.where('project_id', '=', p.project_id)
      const rows = (await qb.execute()) as Row[]
      return result('Quality test results', [C.d('date', 'Date'), C.t('test_type', 'Test', 140), C.t('sample_ref', 'Sample', 100), C.t('element', 'Element', 140), C.i('age_days', 'Age'), C.n('required_value', 'Required'), C.n('result_value', 'Result'), C.t('unit', 'Unit', 60), C.t('result', 'Pass/fail', 80), C.t('lab', 'Lab', 140)], rows, { subtitle: period(p), drill: { entity: 'quality_tests', idField: 'id' } })
    }
  },
  {
    id: 'salary_sheet',
    module: 'hr',
    group: 'HR & payroll',
    title: ['Salary sheet', 'বেতন শিট'],
    params: [P.month()],
    async run(q, ctx, p) {
      const run = (await base(q, ctx, 'payroll_runs').selectAll().where('month', '=', p.month).executeTakeFirst()) as Row | undefined
      if (!run) return result(`Salary sheet ${p.month}`, [C.t('name', 'Employee', 200)], [], { subtitle: 'No payroll for this month yet' })
      const rows = ((await base(q, ctx, 'payslips', 's').innerJoin('employees as e', 'e.id', 's.employee_id').select(['e.code', 'e.name', 'e.designation', 's.present_days', 's.gross', 's.absent_deduction', 's.advance_deduction', 's.pf', 's.tax', 's.other_deduction', 's.net']).where('s.payroll_run_id', '=', run.id).orderBy('e.code').execute()) as Row[]).map((r): Row => ({ ...r, ...Object.fromEntries(['gross', 'absent_deduction', 'advance_deduction', 'pf', 'tax', 'other_deduction', 'net'].map((k) => [k, Number(r[k] || 0)])) }))
      return result(`Salary sheet ${p.month}`, [C.t('code', 'ID', 80), C.t('name', 'Employee', 180), C.t('designation', 'Designation', 140), C.n('present_days', 'Days'), C.m('gross', 'Gross'), C.m('absent_deduction', 'Absence'), C.m('advance_deduction', 'Advance'), C.m('pf', 'PF'), C.m('tax', 'Tax'), C.m('net', 'Net pay')], rows, { subtitle: `Status: ${run.status}` })
    }
  },
  {
    id: 'staff_attendance',
    module: 'hr',
    group: 'HR & payroll',
    title: ['Staff attendance summary', 'স্টাফ হাজিরা সারাংশ'],
    params: [P.month()],
    async run(q, ctx, p) {
      const start = `${p.month}-01`
      const end = addDays(addMonths(start, 1), -1)
      const att = (await base(q, ctx, 'hr_attendance', 'a').innerJoin('employees as e', 'e.id', 'a.employee_id').select(['e.id', 'e.code', 'e.name', 'a.status']).where('a.date', '>=', start).where('a.date', '<=', end).execute()) as Row[]
      const by = new Map<string, Row>()
      for (const a of att) {
        const r = by.get(a.id) ?? { code: a.code, name: a.name, present: 0, late: 0, absent: 0, leave: 0, half_day: 0 }
        if (a.status in r) r[a.status]++
        by.set(a.id, r)
      }
      return result(`Staff attendance ${p.month}`, [C.t('code', 'ID', 80), C.t('name', 'Employee', 200), C.i('present', 'Present', true), C.i('late', 'Late', true), C.i('half_day', 'Half day', true), C.i('absent', 'Absent', true), C.i('leave', 'Leave', true)], [...by.values()])
    }
  },
  {
    id: 'advance_outstanding',
    module: 'hr',
    group: 'HR & payroll',
    title: ['Employee advances outstanding', 'কর্মচারী অগ্রিম বকেয়া'],
    params: [],
    async run(q, ctx) {
      const rows = ((await base(q, ctx, 'employee_loans', 'l').innerJoin('employees as e', 'e.id', 'l.employee_id').select(['e.name', 'l.date', 'l.kind', 'l.amount', 'l.monthly_deduction', 'l.recovered', 'l.status']).where('l.status', '=', 'active').execute()) as Row[]).map((r): Row => ({ ...r, amount: Number(r.amount), recovered: Number(r.recovered || 0), balance: Number(r.amount) - Number(r.recovered || 0) }))
      return result('Employee advances outstanding', [C.t('name', 'Employee', 200), C.d('date', 'Date'), C.t('kind', 'Type', 90), C.m('amount', 'Amount'), C.m('monthly_deduction', 'Monthly', false), C.m('recovered', 'Recovered'), C.m('balance', 'Balance')], rows)
    }
  }
]
