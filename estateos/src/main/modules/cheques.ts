/** Cheque register: received cheques sit in "Cheques in hand" until cleared; dishonour reverses the receipt. */
import type { Row } from '@shared/ipc'
import { todayISO } from '@shared/bd'
import { E } from '../core/errors'
import { findById, findOne, insertRow, patchRow, type Q } from '../core/repo'
import type { Ctx } from '../core/context'
import { registerHooks, runHookAction } from '../core/entity-service'
import { postVoucher, accountId, bankLedger } from './ledger'
import { audit } from '../core/audit'

export async function registerChequeReceived(q: Q, ctx: Ctx, receipt: Row, partyName: string): Promise<void> {
  await insertRow(q, ctx, 'cheques', {
    direction: 'received',
    cheque_no: receipt.cheque_no,
    bank_name: receipt.cheque_bank,
    cheque_date: receipt.cheque_date || receipt.date,
    amount: receipt.amount,
    party_name: partyName,
    source_entity: 'receipts',
    source_id: receipt.id,
    bank_account_id: receipt.bank_account_id,
    status: 'in_hand'
  })
}

export async function registerChequeIssued(q: Q, ctx: Ctx, payment: Row, partyEntity: string, partyId: string, sourceEntity: string): Promise<void> {
  const party = await findById(q, ctx, partyEntity, partyId)
  await insertRow(q, ctx, 'cheques', {
    direction: 'issued',
    cheque_no: payment.cheque_no,
    bank_name: payment.cheque_bank,
    cheque_date: payment.cheque_date || payment.date,
    amount: payment.amount,
    party_name: party?.name ?? '',
    source_entity: sourceEntity,
    source_id: payment.id,
    bank_account_id: payment.bank_account_id,
    status: 'in_hand'
  })
}

export function registerCheques(): void {
  registerHooks('cheques', {
    actions: {
      async deposit(q, ctx, row, params) {
        await patchRow(q, ctx, 'cheques', row.id, { status: 'deposited', deposit_date: params.date ?? todayISO() })
        return { message: 'Marked as deposited.' }
      },
      async clear(q, ctx, row, params) {
        const date = params.date ?? todayISO()
        if (row.direction === 'received') {
          if (!row.bank_account_id) throw E.rule('Choose the bank account the cheque was deposited into.')
          const receipt = row.source_entity === 'receipts' && row.source_id ? await findById(q, ctx, 'receipts', row.source_id) : null
          if (receipt && receipt.status !== 'posted') throw E.rule('The money receipt for this cheque is not posted.')
          await postVoucher(q, ctx, {
            date,
            type: 'contra',
            narration: `Cheque ${row.cheque_no} cleared${row.party_name ? ' — ' + row.party_name : ''}`,
            source_entity: 'cheques',
            source_id: row.id,
            lines: [
              { account_id: await bankLedger(q, ctx, row.bank_account_id), debit: row.amount },
              { account_id: await accountId(q, ctx, 'cheque_in_hand'), credit: row.amount }
            ]
          })
        }
        await patchRow(q, ctx, 'cheques', row.id, { status: 'cleared', clear_date: date })
        await audit(q, ctx, 'clear', 'cheques', row.id, `Cheque ${row.cheque_no} cleared`)
        return { message: 'Cheque cleared.' }
      },
      async dishonour(q, ctx, row, params) {
        if (row.direction === 'received' && row.source_entity === 'receipts' && row.source_id) {
          const r = await findOne(q, ctx, 'receipts', { id: row.source_id })
          if (r && r.status === 'posted') await runHookAction(q, ctx, 'receipts', r.id, 'bounce', { fromCheque: true, reason: params.reason })
        }
        await patchRow(q, ctx, 'cheques', row.id, { status: 'bounced', bounce_reason: params.reason ?? 'Insufficient funds' })
        await audit(q, ctx, 'dishonour', 'cheques', row.id, `Cheque ${row.cheque_no} dishonoured`)
        return { message: 'Cheque marked as dishonoured and the receipt reversed.' }
      }
    }
  })
}
