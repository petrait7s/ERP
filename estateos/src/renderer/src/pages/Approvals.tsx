import { useState } from 'react'
import { Button, Text, Caption1, tokens, Textarea, TabList, Tab as FTab, Link } from '@fluentui/react-components'
import { Checkmark20Regular, Dismiss20Regular } from '@fluentui/react-icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ENTITY_MAP, label as lbl } from '@shared/schema'
import { useUi, type Tab } from '../store/ui'
import { api } from '../lib/api'
import { useToast } from '../lib/toast'
import { useFmt, relTime } from '../lib/format'
import { Page, PageHeader, PageBody, Card, StatusBadge, EmptyState } from '../components/ui'

export default function Approvals(_: { tab: Tab; active: boolean }) {
  const { t } = useTranslation()
  const ui = useUi()
  const fmt = useFmt()
  const toast = useToast()
  const qc = useQueryClient()
  const [status, setStatus] = useState('pending')
  const [comment, setComment] = useState<Record<string, string>>({})
  const q = useQuery({ queryKey: ['approvals', status], queryFn: () => api('approvals.inbox', { status }) })
  const act = async (id: string, decision: 'approve' | 'reject') => {
    try {
      await api('approvals.act', { id, decision, comment: comment[id] })
      toast(decision === 'approve' ? 'Approved' : 'Rejected')
      qc.invalidateQueries({ queryKey: ['approvals'] })
      qc.invalidateQueries({ queryKey: ['list'] })
    } catch (e) {
      toast((e as Error).message, { intent: 'error' })
    }
  }
  return (
    <Page>
      <PageHeader title={t('nav.approvals')} />
      <div style={{ padding: '0 12px' }}><TabList selectedValue={status} onTabSelect={(_, d) => setStatus(d.value as string)} size="small">{['pending', 'approved', 'rejected'].map((s) => <FTab key={s} value={s}>{fmt.enum(s)}</FTab>)}</TabList></div>
      <PageBody style={{ background: tokens.colorNeutralBackground2 }}>
        {q.data?.length === 0 && <EmptyState title={t('appr.empty')} body="" />}
        <div style={{ display: 'grid', gap: 10, maxWidth: 900 }}>
          {q.data?.map((r) => (
            <Card key={r.id}>
              <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                <div style={{ flex: 1, display: 'grid', gap: 4 }}>
                  <Link onClick={() => ENTITY_MAP[r.entity] && ui.openTab({ kind: 'record', entity: r.entity, recordId: r.record_id, title: r.title })}><Text weight="semibold">{r.title}</Text></Link>
                  <Caption1>{ENTITY_MAP[r.entity] ? lbl(ENTITY_MAP[r.entity].label, ui.lang) : r.entity} · {fmt.money(r.amount)} · level {r.current_level}/{r.total_levels} · by {r.requested_by_name} · {relTime(r.created_at, ui.lang)}</Caption1>
                  {Array.isArray(r.history) && <Caption1 style={{ color: tokens.colorNeutralForeground3 }}>{r.history.map((h: { by: string; action: string; comment?: string }) => `${h.by}: ${h.action}${h.comment ? ` (${h.comment})` : ''}`).join(' → ')}</Caption1>}
                  {r.status === 'pending' && <Textarea placeholder={t('appr.comment')} value={comment[r.id] ?? ''} onChange={(_, d) => setComment({ ...comment, [r.id]: d.value })} rows={1} />}
                </div>
                <StatusBadge value={r.status} />
                {r.status === 'pending' && (
                  <div style={{ display: 'grid', gap: 6 }}>
                    <Button appearance="primary" icon={<Checkmark20Regular />} onClick={() => act(r.id, 'approve')}>{t('appr.approve')}</Button>
                    <Button icon={<Dismiss20Regular />} onClick={() => act(r.id, 'reject')}>{t('appr.reject')}</Button>
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      </PageBody>
    </Page>
  )
}
