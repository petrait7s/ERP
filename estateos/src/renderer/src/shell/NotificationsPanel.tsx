import { OverlayDrawer, DrawerHeader, DrawerHeaderTitle, DrawerBody, Button, Text, Caption1, tokens, Link } from '@fluentui/react-components'
import { Dismiss20Regular, CheckmarkCircle20Regular, ArrowSync20Regular } from '@fluentui/react-icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ENTITY_MAP } from '@shared/schema'
import { useUi } from '../store/ui'
import { api } from '../lib/api'
import { relTime } from '../lib/format'

export function NotificationsPanel() {
  const ui = useUi()
  const { t } = useTranslation()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['notifications', 'all'], queryFn: () => api('notifications.list', { limit: 150 }), enabled: ui.notificationsOpen })
  const refresh = () => qc.invalidateQueries({ queryKey: ['notifications'] })
  return (
    <OverlayDrawer position="end" size="medium" open={ui.notificationsOpen} onOpenChange={(_, d) => ui.setNotifications(d.open)}>
      <DrawerHeader>
        <DrawerHeaderTitle action={<Button appearance="subtle" icon={<Dismiss20Regular />} onClick={() => ui.setNotifications(false)} />}>{t('nav.notifications')}</DrawerHeaderTitle>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button size="small" icon={<CheckmarkCircle20Regular />} onClick={async () => { await api('notifications.markRead', { ids: 'all' }); refresh() }}>Mark all read</Button>
          <Button size="small" icon={<ArrowSync20Regular />} onClick={async () => { await api('notifications.scan'); refresh() }}>Check now</Button>
        </div>
      </DrawerHeader>
      <DrawerBody>
        {q.data?.length === 0 && <Text>{t('empty.title')}</Text>}
        {q.data?.map((n) => (
          <div key={n.id} style={{ padding: '10px 4px', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, opacity: n.is_read ? 0.65 : 1 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'baseline' }}>
              {!n.is_read && <span style={{ width: 8, height: 8, borderRadius: 4, background: tokens.colorBrandBackground, flexShrink: 0 }} />}
              {n.entity && n.record_id && ENTITY_MAP[n.entity] ? (
                <Link onClick={async () => { ui.openTab({ kind: 'record', entity: n.entity!, recordId: n.record_id!, title: n.title }); ui.setNotifications(false); await api('notifications.markRead', { ids: [n.id] }); refresh() }}>{n.title}</Link>
              ) : (
                <Text weight="semibold">{n.title}</Text>
              )}
            </div>
            {n.body && <Text size={200} block>{n.body}</Text>}
            <Caption1 style={{ color: tokens.colorNeutralForeground3 }}>{relTime(n.created_at, ui.lang)}</Caption1>
          </div>
        ))}
      </DrawerBody>
    </OverlayDrawer>
  )
}
