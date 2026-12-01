import { Button, Text, Caption1, tokens, Link } from '@fluentui/react-components'
import { CheckmarkCircle20Regular, ArrowSync20Regular, Add20Regular } from '@fluentui/react-icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ENTITY_MAP } from '@shared/schema'
import { useUi, type Tab } from '../store/ui'
import { api } from '../lib/api'
import { relTime, useFmt } from '../lib/format'
import { Page, PageHeader, PageBody, Card } from '../components/ui'

export default function Notifications(_: { tab: Tab; active: boolean }) {
  const { t } = useTranslation()
  const ui = useUi()
  const fmt = useFmt()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['notifications', 'page'], queryFn: () => api('notifications.list', { limit: 500 }) })
  const rem = useQuery({ queryKey: ['list', 'reminders', 'open'], queryFn: () => api('entity.list', { entity: 'reminders', filters: [{ field: 'is_done', op: 'eq', value: false }] }) })
  const refresh = () => qc.invalidateQueries({ queryKey: ['notifications'] })
  return (
    <Page>
      <PageHeader title={t('nav.notifications')} commands={<>
        <Button icon={<Add20Regular />} onClick={() => ui.openTab({ kind: 'record', entity: 'reminders', title: 'New reminder' })}>Reminder</Button>
        <Button icon={<CheckmarkCircle20Regular />} onClick={async () => { await api('notifications.markRead', { ids: 'all' }); refresh() }}>Mark all read</Button>
        <Button icon={<ArrowSync20Regular />} onClick={async () => { await api('notifications.scan'); refresh() }}>Check now</Button>
      </>} />
      <PageBody style={{ background: tokens.colorNeutralBackground2 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12, alignItems: 'start' }}>
          <Card title={`${q.data?.length ?? 0} notifications`}>
            {q.data?.map((n) => (
              <div key={n.id} style={{ padding: '8px 0', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, opacity: n.is_read ? 0.6 : 1 }}>
                {n.entity && n.record_id && ENTITY_MAP[n.entity] ? <Link onClick={() => { ui.openTab({ kind: 'record', entity: n.entity!, recordId: n.record_id!, title: n.title }); api('notifications.markRead', { ids: [n.id] }).then(refresh) }}>{n.title}</Link> : <Text weight="semibold">{n.title}</Text>}
                {n.body && <Text block size={200}>{n.body}</Text>}
                <Caption1 style={{ color: tokens.colorNeutralForeground3 }}>{fmt.enum(n.kind)} · {relTime(n.created_at, ui.lang)}</Caption1>
              </div>
            ))}
          </Card>
          <Card title="Open reminders">
            {rem.data?.rows.map((r) => (
              <div key={r.id} style={{ padding: '6px 0' }}><Link onClick={() => ui.openTab({ kind: 'record', entity: 'reminders', recordId: r.id, title: r.title })}>{r.title}</Link><Caption1 block>{fmt.date(r.due_date)}</Caption1></div>
            ))}
            {rem.data?.rows.length === 0 && <Caption1>None</Caption1>}
          </Card>
        </div>
      </PageBody>
    </Page>
  )
}
