/** Projects, buildings, land parcels, landowner agreements & payments, permits. */
import { convertArea, todayISO, type AreaUnit } from '@shared/bd'
import { formatMoney } from '@shared/money'
import { E } from '../core/errors'
import { findById, findWhere, insertRow, mustFind, patchRow } from '../core/repo'
import { registerHooks } from '../core/entity-service'
import { audit } from '../core/audit'
import { postVoucher, reverseVoucher, bankLedger } from './ledger'
import { registerChequeIssued } from './cheques'

export function registerProject(): void {
  registerHooks('projects', {
    async afterSave(q, ctx, row) {
      if (!row.cost_center_id) {
        const cc = await insertRow(q, ctx, 'cost_centers', { code: row.code, name: row.name, project_id: row.id, is_active: true })
        await patchRow(q, ctx, 'projects', row.id, { cost_center_id: cc.id })
      } else {
        const cc = await findById(q, ctx, 'cost_centers', row.cost_center_id)
        if (cc && cc.name !== row.name) await patchRow(q, ctx, 'cost_centers', cc.id, { name: row.name, code: row.code })
      }
    }
  })

  registerHooks('buildings', {
    async beforeSave(_q, _ctx, d) {
      if (Number(d.floors) < 1 || Number(d.floors) > 80) throw E.validation('Floors must be between 1 and 80.')
    }
  })

  registerHooks('land_parcels', {
    async beforeSave(_q, _ctx, d) {
      d.area_sft = convertArea(Number(d.area_value) || 0, (d.area_unit || 'katha') as AreaUnit, 'sft', 2)
    }
  })

  registerHooks('landowner_agreements', {
    async beforeSave(_q, _ctx, d) {
      const dev = Number(d.developer_share_pct) || 0
      if (dev < 0 || dev > 100) throw E.validation('Developer share must be between 0 and 100%.')
      d.landowner_share_pct = Math.round((100 - dev) * 100) / 100
      d.paid_total ??= 0
    }
  })

  registerHooks('landowner_payments', {
    async beforeSave(q, ctx, d) {
      const a = await mustFind(q, ctx, 'landowner_agreements', d.agreement_id)
      d.landowner_id = a.landowner_id
      if (Number(d.amount) <= 0) throw E.validation('Amount must be greater than zero.')
    },
    actions: {
      async post(q, ctx, row) {
        const a = await mustFind(q, ctx, 'landowner_agreements', row.agreement_id)
        const debitKey: Record<string, string> = { signing_money: 'landowner_advance', security_deposit: 'landowner_security', rent: 'wip_overhead', cash_share: 'wip_land', adjustment: 'wip_land', other: 'wip_land' }
        const voucherId = await postVoucher(q, ctx, {
          date: row.date,
          type: 'payment',
          narration: `Landowner payment ${row.code} (${String(row.kind).replace(/_/g, ' ')}) — agreement ${a.code}`,
          project_id: a.project_id,
          source_entity: 'landowner_payments',
          source_id: row.id,
          lines: [
            { account: debitKey[row.kind] ?? 'wip_land', debit: row.amount, party_type: 'landowner', party_id: row.landowner_id },
            { account_id: await bankLedger(q, ctx, row.bank_account_id), credit: row.amount }
          ]
        })
        if (row.method === 'cheque' && row.cheque_no) await registerChequeIssued(q, ctx, row, 'landowners', row.landowner_id, 'landowner_payments')
        await patchRow(q, ctx, 'landowner_payments', row.id, { status: 'posted', voucher_id: voucherId })
        await patchRow(q, ctx, 'landowner_agreements', a.id, { paid_total: Number(a.paid_total || 0) + Number(row.amount), status: a.status === 'draft' ? 'active' : a.status })
        await audit(q, ctx, 'post', 'landowner_payments', row.id, `Posted landowner payment ${row.code} — ${formatMoney(row.amount)}`)
        return { message: 'Payment posted.' }
      },
      async reverse(q, ctx, row) {
        if (row.voucher_id) await reverseVoucher(q, ctx, row.voucher_id, todayISO(), 'Landowner payment reversal')
        const a = await mustFind(q, ctx, 'landowner_agreements', row.agreement_id)
        await patchRow(q, ctx, 'landowner_agreements', a.id, { paid_total: Math.max(0, Number(a.paid_total || 0) - Number(row.amount)) })
        await patchRow(q, ctx, 'landowner_payments', row.id, { status: 'cancelled' })
        return { message: 'Payment reversed.' }
      }
    }
  })

  registerHooks('permits', {
    async beforeSave(_q, _ctx, d) {
      if (d.expiry_date && d.expiry_date < todayISO() && d.status === 'approved') d.status = 'expired'
    }
  })
}

export async function recomputeProjectProgress(q: any, ctx: any, projectId: string): Promise<void> {
  const ms = await findWhere(q, ctx, 'milestones', { project_id: projectId })
  const tw = ms.reduce((s, m) => s + (Number(m.weight_pct) || 0), 0)
  let pct = 0
  if (tw > 0) pct = ms.reduce((s, m) => s + ((Number(m.weight_pct) || 0) * (Number(m.progress_pct) || 0)) / tw, 0)
  else if (ms.length) pct = ms.reduce((s, m) => s + (Number(m.progress_pct) || 0), 0) / ms.length
  await patchRow(q, ctx, 'projects', projectId, { progress_pct: Math.round(pct * 10) / 10 })
}
