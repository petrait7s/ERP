import { useState } from 'react'
import { Field, Text, tokens, Button } from '@fluentui/react-components'
import { Print20Regular } from '@fluentui/react-icons'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import type { Row } from '@shared/ipc'
import { type Tab } from '../store/ui'
import { api } from '../lib/api'
import { useFmt } from '../lib/format'
import { Page, PageHeader, PageBody, Card, StatusBadge } from '../components/ui'
import { RefPicker } from '../components/fields'
import { DataGrid } from '../components/DataGrid'
import { PrintDialog, type PrintRequest } from '../components/record'

export default function Statement({ tab }: { tab: Tab; active: boolean }) {
  const { t } = useTranslation()
  const fmt = useFmt()
  const [customer, setCustomer] = useState<string | null>((tab.params?.customerId as string) ?? null)
  const [printReq, setPrintReq] = useState<PrintRequest | null>(null)
  const q = useQuery({ queryKey: ['statement', customer], queryFn: () => api('sales.statement', { customerId: customer! }), enabled: !!customer })
  return (
    <Page>
      <PageHeader title={t('nav.statement')} commands={<>
        <div style={{ width: 300 }}><RefPicker entity="customers" value={customer} onChange={setCustomer} /></div>
        <Button icon={<Print20Regular />} disabled={!customer} onClick={() => setPrintReq({ template: 'customer_statement', entity: 'customers', id: customer!, title: 'Customer statement' })}>{t('common.print')}</Button>
      </>} />
      <PageBody style={{ background: tokens.colorNeutralBackground2 }}>
        {!customer && <Text>Choose a customer to see the statement.</Text>}
        {q.data && (
          <div style={{ display: 'grid', gap: 12 }}>
            <Card title={q.data.customer.name}>
              <Text>{q.data.customer.mobile} · NID {q.data.customer.nid ?? '—'} · {q.data.customer.present_address ?? ''}</Text>
            </Card>
            {(q.data.bookings as Row[]).map((bk) => (
              <Card key={bk.booking.id} title={`${bk.project?.name ?? ''} · ${bk.unit?.code ?? ''} · ${bk.booking.code}`} actions={<StatusBadge value={bk.booking.status} />}>
                <Text block>Price {fmt.money(bk.booking.net_price)} · Received {fmt.money(bk.booking.paid_total)} · <b>Balance {fmt.money(bk.booking.due_total)}</b></Text>
                <div style={{ height: Math.min(380, 70 + bk.installments.length * 32), marginTop: 8 }}>
                  <DataGrid storageKey="stmt-inst" columns={[{ key: 'seq', label: '#', type: 'int', width: 50 }, { key: 'title', label: 'Installment', width: 240 }, { key: 'due_date', label: 'Due', type: 'date' }, { key: 'amount', label: 'Amount', type: 'money', total: true }, { key: 'paid', label: 'Paid', type: 'money', total: true }, { key: 'status', label: 'Status', type: 'status' }]} rows={bk.installments} />
                </div>
              </Card>
            ))}
          </div>
        )}
      </PageBody>
      <PrintDialog req={printReq} onClose={() => setPrintReq(null)} />
    </Page>
  )
}
void Field
