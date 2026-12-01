import { useEffect, useState } from 'react'
import { Dropdown, Option, Text, Caption1, tokens, Button, Popover, PopoverSurface, Tooltip, makeStyles } from '@fluentui/react-components'
import { ArrowClockwise20Regular } from '@fluentui/react-icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import type { StackCell } from '@shared/ipc'
import { hasPerm } from '@shared/permissions'
import { useUi, type Tab } from '../store/ui'
import { api } from '../lib/api'
import { useToast } from '../lib/toast'
import { useFmt } from '../lib/format'
import { Page, PageHeader, PageBody, Card, EmptyState, Skeleton } from '../components/ui'

export const UNIT_COLORS: Record<string, string> = { available: '#2f8f4e', hold: '#d08a00', booked: '#2b6cb0', sold: '#5a3e9a', landowner: '#8a6a3b', blocked: '#7a7f86' }

const useStyles = makeStyles({
  cell: { width: '92px', height: '54px', borderRadius: '6px', color: 'white', padding: '4px 6px', fontSize: '11px', cursor: 'pointer', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', transition: 'transform 100ms, box-shadow 100ms', ':hover': { transform: 'scale(1.04)', boxShadow: tokens.shadow8 } }
})

export default function UnitStack({ tab }: { tab: Tab; active: boolean }) {
  const s = useStyles()
  const { t } = useTranslation()
  const ui = useUi()
  const fmt = useFmt()
  const toast = useToast()
  const qc = useQueryClient()
  const projects = useQuery({ queryKey: ['lookup', 'projects', 'all'], queryFn: () => api('entity.lookup', { entity: 'projects', limit: 100 }) })
  const [project, setProject] = useState<string | undefined>(tab.params?.projectId as string)
  useEffect(() => {
    if (!project && projects.data?.[0]) setProject(projects.data[0].id)
  }, [projects.data, project])
  const q = useQuery({ queryKey: ['stack', project], queryFn: () => api('units.stack', { projectId: project! }), enabled: !!project })
  const [sel, setSel] = useState<{ cell: StackCell; el: HTMLElement } | null>(null)
  const canBook = hasPerm(ui.session?.permissions ?? [], 'sales', 'create')
  const act = async (action: 'hold' | 'release') => {
    try {
      await api('entity.action', { entity: 'units', id: sel!.cell.id, action })
      setSel(null)
      qc.invalidateQueries({ queryKey: ['stack'] })
    } catch (e) {
      toast((e as Error).message, { intent: 'error' })
    }
  }
  return (
    <Page>
      <PageHeader
        title={t('nav.stack')}
        commands={
          <>
            <Dropdown value={projects.data?.find((p) => p.id === project)?.label ?? ''} onOptionSelect={(_, d) => setProject(d.optionValue)} style={{ minWidth: 260 }} placeholder="Project">
              {(projects.data ?? []).map((p) => <Option key={p.id} value={p.id}>{p.label}</Option>)}
            </Dropdown>
            <Button appearance="subtle" icon={<ArrowClockwise20Regular />} onClick={() => q.refetch()} />
          </>
        }
      />
      <PageBody style={{ background: tokens.colorNeutralBackground2 }}>
        {!project ? <EmptyState title={t('stack.chooseProject')} body="" /> : !q.data ? <Skeleton /> : (
          <div style={{ display: 'grid', gap: 14 }}>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {Object.entries(UNIT_COLORS).map(([k, c]) => {
                const sm = q.data.summary[k]
                return (
                  <Card key={k} style={{ padding: '8px 12px', minWidth: 150, borderLeft: `4px solid ${c}` }}>
                    <Text weight="semibold">{fmt.enum(k)}</Text>
                    <Caption1 block>{sm?.count ?? 0} units · {fmt.num(sm?.sft ?? 0, 0)} sft</Caption1>
                    <Caption1 block>{fmt.money(sm?.value ?? 0)}</Caption1>
                  </Card>
                )
              })}
            </div>
            <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-start' }}>
              {q.data.buildings.map((b) => {
                const floors = [...new Set(b.units.map((u) => u.floor))].sort((a, z) => z - a)
                return (
                  <Card key={b.id} title={b.name}>
                    <div style={{ display: 'grid', gap: 4 }}>
                      {floors.map((fl) => (
                        <div key={fl} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                          <Caption1 style={{ width: 52, color: tokens.colorNeutralForeground3 }}>{fl === 0 ? 'Parking' : `${t('stack.floor')} ${fl}`}</Caption1>
                          {b.units.filter((u) => u.floor === fl).sort((a, z) => a.code.localeCompare(z.code)).map((u) => (
                            <Tooltip key={u.id} relationship="description" content={`${u.code} · ${fmt.enum(u.type)} · ${fmt.num(u.size_sft, 0)} sft · ${fmt.money(u.total_price)}${u.customer ? ' · ' + u.customer : ''}`}>
                              <div className={s.cell} style={{ background: UNIT_COLORS[u.status] ?? '#888', width: u.type === 'parking' ? 56 : undefined }} onClick={(e) => setSel({ cell: u, el: e.currentTarget })} role="button" tabIndex={0}>
                                <b>{u.code.split('-').pop()}</b>
                                {u.type !== 'parking' && <span style={{ opacity: 0.9 }}>{fmt.num(u.size_sft, 0)} sft</span>}
                              </div>
                            </Tooltip>
                          ))}
                        </div>
                      ))}
                    </div>
                  </Card>
                )
              })}
            </div>
          </div>
        )}
      </PageBody>
      <Popover open={!!sel} onOpenChange={(_, d) => !d.open && setSel(null)} positioning={{ target: sel?.el }}>
        <PopoverSurface style={{ display: 'grid', gap: 6, minWidth: 240 }}>
          {sel && (
            <>
              <Text weight="semibold">{sel.cell.code} · {fmt.enum(sel.cell.status)}</Text>
              <Caption1>{fmt.enum(sel.cell.type)} · {fmt.num(sel.cell.size_sft, 0)} sft{sel.cell.facing ? ` · ${fmt.enum(sel.cell.facing)}` : ''}</Caption1>
              <Text>{fmt.money(sel.cell.total_price)}</Text>
              {sel.cell.customer && <Caption1>{sel.cell.customer}</Caption1>}
              {sel.cell.hold_until && <Caption1>Hold until {fmt.date(sel.cell.hold_until)}</Caption1>}
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <Button size="small" onClick={() => { ui.openTab({ kind: 'record', entity: 'units', recordId: sel.cell.id, title: `Unit ${sel.cell.code}` }); setSel(null) }}>{t('stack.open')}</Button>
                {canBook && ['available', 'hold'].includes(sel.cell.status) && <Button size="small" appearance="primary" onClick={() => { ui.openTab({ kind: 'page', page: 'booking-wizard', title: t('nav.bookingWizard'), params: { unitId: sel.cell.id, projectId: project } }); setSel(null) }}>{t('stack.book')}</Button>}
                {sel.cell.status === 'available' && <Button size="small" onClick={() => act('hold')}>{t('stack.hold')}</Button>}
                {sel.cell.status === 'hold' && <Button size="small" onClick={() => act('release')}>Release</Button>}
              </div>
            </>
          )}
        </PopoverSurface>
      </Popover>
    </Page>
  )
}
