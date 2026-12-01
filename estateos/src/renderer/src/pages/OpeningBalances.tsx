import { useMemo, useState } from 'react'
import { Button, Field, Input, Text, tokens, Caption1, MessageBar, MessageBarBody } from '@fluentui/react-components'
import { Save20Regular } from '@fluentui/react-icons'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { todayISO } from '@shared/bd'
import { type Tab } from '../store/ui'
import { api } from '../lib/api'
import { useToast } from '../lib/toast'
import { useFmt } from '../lib/format'
import { Page, PageHeader, PageBody, Card, Skeleton } from '../components/ui'
import { MoneyInput } from '../components/fields'

export default function OpeningBalances(_: { tab: Tab; active: boolean }) {
  const { t } = useTranslation()
  const fmt = useFmt()
  const toast = useToast()
  const q = useQuery({ queryKey: ['coa-all'], queryFn: () => api('entity.list', { entity: 'accounts', limit: 2000, sort: [{ field: 'code', dir: 'asc' }] }) })
  const [vals, setVals] = useState<Record<string, { dr: number; cr: number }>>({})
  const [date, setDate] = useState(todayISO().slice(0, 4) + '-07-01')
  const accounts = useMemo(() => (q.data?.rows ?? []).filter((a) => !a.is_group && ['asset', 'liability', 'equity'].includes(a.type)), [q.data])
  const v = (id: string, a: { opening_balance?: number }) => vals[id] ?? { dr: Math.max(0, a.opening_balance ?? 0), cr: Math.max(0, -(a.opening_balance ?? 0)) }
  const totDr = accounts.reduce((s, a) => s + v(a.id, a).dr, 0)
  const totCr = accounts.reduce((s, a) => s + v(a.id, a).cr, 0)
  const save = async () => {
    try {
      await api('accounts.opening', { date, lines: accounts.map((a) => ({ account_id: a.id, amount: v(a.id, a).dr - v(a.id, a).cr })).filter((l) => l.amount) })
      toast('Opening balances posted')
      q.refetch()
    } catch (e) {
      toast((e as Error).message, { intent: 'error' })
    }
  }
  return (
    <Page>
      <PageHeader title={t('nav.opening')} commands={<><Field label="As on" orientation="horizontal"><Input type="date" value={date} onChange={(_, d) => setDate(d.value)} /></Field><Button appearance="primary" icon={<Save20Regular />} onClick={save}>Post opening balances</Button></>} />
      <PageBody style={{ background: tokens.colorNeutralBackground2 }}>
        <MessageBar intent="info" style={{ marginBottom: 12 }}><MessageBarBody>Enter balances from your previous books. Any difference between debit and credit goes to “Opening balance equity”. Customer/vendor dues can also be imported from Excel (Settings → Import).</MessageBarBody></MessageBar>
        {!q.data ? <Skeleton /> : (
          <Card>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr style={{ textAlign: 'left' }}><th>Code</th><th>Account</th><th>Type</th><th style={{ textAlign: 'right' }}>Debit</th><th style={{ textAlign: 'right' }}>Credit</th></tr></thead>
              <tbody>
                {accounts.map((a) => (
                  <tr key={a.id} style={{ borderBottom: `1px solid ${tokens.colorNeutralStroke3}` }}>
                    <td style={{ padding: 4 }}>{a.code}</td><td>{a.name}</td><td><Caption1>{fmt.enum(a.type)}</Caption1></td>
                    <td style={{ width: 170 }}><MoneyInput size="small" value={v(a.id, a).dr} onChange={(x) => setVals({ ...vals, [a.id]: { dr: x ?? 0, cr: 0 } })} /></td>
                    <td style={{ width: 170 }}><MoneyInput size="small" value={v(a.id, a).cr} onChange={(x) => setVals({ ...vals, [a.id]: { dr: 0, cr: x ?? 0 } })} /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td /><td><b>Total</b></td><td /><td className="money"><b>{fmt.money(totDr)}</b></td><td className="money"><b>{fmt.money(totCr)}</b></td></tr></tfoot>
            </table>
            <Text block style={{ marginTop: 8 }}>Difference to opening equity: {fmt.money(totDr - totCr)}</Text>
          </Card>
        )}
      </PageBody>
    </Page>
  )
}
