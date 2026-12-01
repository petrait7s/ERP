import { useState } from 'react'
import { Button, Text, Caption1, tokens, Field, Input } from '@fluentui/react-components'
import { ArrowSync20Regular, ArrowDownload20Regular, Link20Regular, Dismiss20Regular } from '@fluentui/react-icons'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import type { Row } from '@shared/ipc'
import { useUi, type Tab } from '../store/ui'
import { api } from '../lib/api'
import { useToast } from '../lib/toast'
import { useFmt } from '../lib/format'
import { Page, PageHeader, PageBody, Card, StatusBadge } from '../components/ui'
import { RefPicker } from '../components/fields'
import { DataGrid } from '../components/DataGrid'

export default function BankRecon(_: { tab: Tab; active: boolean }) {
  const { t } = useTranslation()
  const ui = useUi()
  const fmt = useFmt()
  const toast = useToast()
  const [bank, setBank] = useState<string | null>(null)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [st, setSt] = useState<Row | null>(null)
  const [bk, setBk] = useState<Row | null>(null)
  const q = useQuery({ queryKey: ['recon', bank, from, to], queryFn: () => api('bank.recon', { bankAccountId: bank!, from: from || undefined, to: to || undefined }), enabled: !!bank })
  const d = q.data as Row | undefined
  const match = async (ignore = false) => {
    try {
      await api('bank.match', { statementLineId: st!.id, voucherLineId: ignore ? null : bk?.id ?? null, ignore })
      setSt(null)
      setBk(null)
      q.refetch()
    } catch (e) {
      toast((e as Error).message, { intent: 'error' })
    }
  }
  return (
    <Page>
      <PageHeader title={t('nav.recon')} commands={<>
        <div style={{ width: 260 }}><RefPicker entity="bank_accounts" value={bank} onChange={setBank} /></div>
        <Button icon={<ArrowDownload20Regular />} onClick={() => ui.openTab({ kind: 'page', page: 'import', title: t('nav.import'), params: { kind: 'bank_statement', bankAccountId: bank } })}>Import statement</Button>
        <Button icon={<ArrowSync20Regular />} disabled={!bank} onClick={async () => { const r = await api('bank.autoMatch', { bankAccountId: bank! }); toast(`${r.matched} lines matched`); q.refetch() }}>Auto-match</Button>
      </>} />
      <div style={{ display: 'flex', gap: 12, padding: '8px 16px', alignItems: 'flex-end' }}>
        <Field label="From" size="small"><Input type="date" value={from} onChange={(_, x) => setFrom(x.value)} /></Field>
        <Field label="To" size="small"><Input type="date" value={to} onChange={(_, x) => setTo(x.value)} /></Field>
        {d && <Text>Book balance <b>{fmt.money(d.bookBalance)}</b> · Statement balance <b>{fmt.money(d.statementBalance)}</b> · Unreconciled book entries <b>{fmt.money(d.unreconciledBook)}</b></Text>}
      </div>
      <PageBody style={{ background: tokens.colorNeutralBackground2 }}>
        {!bank ? <Text>Choose a bank account. Import the bank statement (Excel/CSV), then auto-match or pair lines manually.</Text> : (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, height: '100%' }}>
            <Card title="Bank statement" actions={st ? <div style={{ display: 'flex', gap: 4 }}><Button size="small" icon={<Link20Regular />} disabled={!bk} appearance="primary" onClick={() => match(false)}>Match</Button><Button size="small" icon={<Dismiss20Regular />} onClick={() => match(true)}>Ignore</Button></div> : undefined}>
              <div style={{ height: 'calc(100vh - 320px)' }}>
                <DataGrid storageKey="recon-st" columns={[{ key: 'date', label: 'Date', type: 'date' }, { key: 'description', label: 'Description', width: 200 }, { key: 'deposit', label: 'Deposit', type: 'money' }, { key: 'withdrawal', label: 'Withdrawal', type: 'money' }, { key: 'match_status', label: 'Match', type: 'status', render: (r) => <StatusBadge value={r.match_status} /> }]} rows={(d?.statement ?? []) as Row[]} onOpen={setSt} rowStyle={(r) => (st?.id === r.id ? { background: tokens.colorBrandBackground2 } : undefined)} showTotals={false} />
              </div>
              <Caption1>Double-click a statement line, then double-click the matching book entry, then Match.</Caption1>
            </Card>
            <Card title="Book entries (ledger)">
              <div style={{ height: 'calc(100vh - 320px)' }}>
                <DataGrid storageKey="recon-bk" columns={[{ key: 'date', label: 'Date', type: 'date' }, { key: 'code', label: 'Voucher', width: 120 }, { key: 'narration', label: 'Narration', width: 220 }, { key: 'debit', label: 'Debit', type: 'money' }, { key: 'credit', label: 'Credit', type: 'money' }, { key: 'reconciled', label: '✓', type: 'bool', width: 50 }]} rows={(d?.book ?? []) as Row[]} onOpen={setBk} rowStyle={(r) => (bk?.id === r.id ? { background: tokens.colorBrandBackground2 } : r.reconciled ? { opacity: 0.55 } : undefined)} showTotals={false} />
              </div>
            </Card>
          </div>
        )}
      </PageBody>
    </Page>
  )
}
