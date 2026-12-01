import { Button, Switch, Text, tokens, Caption1, Field, Input } from '@fluentui/react-components'
import { Add20Regular, LockClosed20Regular, Calculator20Regular } from '@fluentui/react-icons'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { todayISO } from '@shared/bd'
import { type Tab } from '../store/ui'
import { api } from '../lib/api'
import { useToast } from '../lib/toast'
import { useFmt } from '../lib/format'
import { Page, PageHeader, PageBody, Card, useConfirm } from '../components/ui'

export default function Periods(_: { tab: Tab; active: boolean }) {
  const { t } = useTranslation()
  const fmt = useFmt()
  const toast = useToast()
  const confirm = useConfirm()
  const [start, setStart] = useState(`${new Date().getFullYear()}-07-01`)
  const [dep, setDep] = useState(todayISO())
  const fys = useQuery({ queryKey: ['fys'], queryFn: () => api('entity.list', { entity: 'fiscal_years', sort: [{ field: 'start_date', dir: 'desc' }] }) })
  const periods = useQuery({ queryKey: ['periods'], queryFn: () => api('entity.list', { entity: 'fiscal_periods', limit: 500, sort: [{ field: 'start_date', dir: 'asc' }] }) })
  const err = (e: unknown) => toast((e as Error).message, { intent: 'error' })
  return (
    <Page>
      <PageHeader title={t('nav.periods')} commands={<>
        <Field orientation="horizontal" label="New year starts"><Input type="date" value={start} onChange={(_, d) => setStart(d.value)} /></Field>
        <Button icon={<Add20Regular />} onClick={() => api('accounts.createFiscalYear', { startDate: start }).then(() => { fys.refetch(); periods.refetch() }).catch(err)}>Create year</Button>
        <Field orientation="horizontal" label="Depreciation up to"><Input type="date" value={dep} onChange={(_, d) => setDep(d.value)} /></Field>
        <Button icon={<Calculator20Regular />} onClick={() => api('accounts.depreciation', { upTo: dep }).then((r) => toast(r.voucherId ? `Depreciation posted for ${r.assets} assets` : 'Nothing to depreciate')).catch(err)}>Run depreciation</Button>
      </>} />
      <PageBody style={{ background: tokens.colorNeutralBackground2 }}>
        <div style={{ display: 'grid', gap: 12 }}>
          {fys.data?.rows.map((fy) => (
            <Card key={fy.id} title={`FY ${fy.name} (${fmt.date(fy.start_date)} – ${fmt.date(fy.end_date)})`} actions={fy.is_closed ? <Caption1>Closed</Caption1> : <Button size="small" icon={<LockClosed20Regular />} onClick={async () => { if (await confirm({ body: `Close FY ${fy.name}? All periods will be locked and profit transferred to retained earnings. A backup is taken first.` })) api('accounts.closeYear', { fiscalYearId: fy.id }).then(() => { fys.refetch(); periods.refetch(); toast('Year closed') }).catch(err) }}>Close year</Button>}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 8 }}>
                {periods.data?.rows.filter((p) => p.fiscal_year_id === fy.id).map((p) => (
                  <div key={p.id} style={{ border: `1px solid ${tokens.colorNeutralStroke2}`, borderRadius: 6, padding: 8 }}>
                    <Text weight="semibold">{p.name}</Text>
                    <Switch label={p.is_locked ? 'Locked' : 'Open'} checked={!!p.is_locked} onChange={(_, d) => api('accounts.lockPeriod', { periodId: p.id, locked: d.checked }).then(() => periods.refetch()).catch(err)} />
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      </PageBody>
    </Page>
  )
}
