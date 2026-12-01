import { useEffect, useState } from 'react'
import { Dropdown, Option, Text, Caption1, tokens, Tooltip } from '@fluentui/react-components'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { parseISODate, todayISO } from '@shared/bd'
import { useUi, type Tab } from '../store/ui'
import { api } from '../lib/api'
import { useFmt } from '../lib/format'
import { Page, PageHeader, PageBody, Card, EmptyState } from '../components/ui'

export default function Gantt(_: { tab: Tab; active: boolean }) {
  const { t } = useTranslation()
  const ui = useUi()
  const fmt = useFmt()
  const projects = useQuery({ queryKey: ['lookup', 'projects', 'all'], queryFn: () => api('entity.lookup', { entity: 'projects', limit: 100 }) })
  const [project, setProject] = useState<string>()
  useEffect(() => {
    if (!project && projects.data?.[0]) setProject(projects.data[0].id)
  }, [projects.data, project])
  const q = useQuery({ queryKey: ['gantt', project], queryFn: () => api('progress.gantt', { projectId: project! }), enabled: !!project })
  const ms = q.data ?? []
  const dates = ms.flatMap((m) => [m.planned_start, m.planned_end, m.actual_start, m.actual_end]).filter(Boolean) as string[]
  const min = dates.length ? parseISODate(dates.reduce((a, b) => (a < b ? a : b))).getTime() : 0
  const max = dates.length ? parseISODate(dates.reduce((a, b) => (a > b ? a : b))).getTime() : 1
  const span = Math.max(1, max - min)
  const pos = (d: string) => ((parseISODate(d).getTime() - min) / span) * 100
  const today = pos(todayISO())
  const months: string[] = []
  if (dates.length) for (let d = new Date(min); d.getTime() <= max; d.setMonth(d.getMonth() + 1)) months.push(d.toISOString().slice(0, 7))
  return (
    <Page>
      <PageHeader title={t('nav.gantt')} commands={<Dropdown value={projects.data?.find((p) => p.id === project)?.label ?? ''} onOptionSelect={(_, d) => setProject(d.optionValue)} style={{ minWidth: 260 }}>{(projects.data ?? []).map((p) => <Option key={p.id} value={p.id}>{p.label}</Option>)}</Dropdown>} />
      <PageBody style={{ background: tokens.colorNeutralBackground2 }}>
        {!ms.length ? <EmptyState title="No milestones" body="Add milestones with planned dates to see the schedule." onCreate={() => ui.openTab({ kind: 'record', entity: 'milestones', title: 'New milestone', params: { defaults: { project_id: project } } })} /> : (
          <Card>
            <div style={{ display: 'grid', gridTemplateColumns: '260px 1fr', gap: 0 }}>
              <div />
              <div style={{ position: 'relative', height: 22, borderBottom: `1px solid ${tokens.colorNeutralStroke2}` }}>
                {months.filter((_, i) => i % Math.ceil(months.length / 14) === 0).map((m) => <Caption1 key={m} style={{ position: 'absolute', left: `${pos(m + '-01')}%`, color: tokens.colorNeutralForeground3 }}>{m}</Caption1>)}
              </div>
              {ms.map((m) => (
                <div key={m.id} style={{ display: 'contents' }}>
                  <div style={{ padding: '8px 8px 8px 0', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, cursor: 'pointer' }} onClick={() => ui.openTab({ kind: 'record', entity: 'milestones', recordId: m.id, title: m.name })}>
                    <Text size={300}>{m.sequence}. {m.name}</Text>
                    <Caption1 block style={{ color: tokens.colorNeutralForeground3 }}>{fmt.pct(m.progress_pct)} · {fmt.enum(m.status)}</Caption1>
                  </div>
                  <div style={{ position: 'relative', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, minHeight: 46 }}>
                    <div style={{ position: 'absolute', left: `${today}%`, top: 0, bottom: 0, width: 2, background: tokens.colorPaletteRedBorder2, opacity: 0.6 }} />
                    {m.planned_start && m.planned_end && (
                      <Tooltip relationship="description" content={`Planned ${fmt.date(m.planned_start)} – ${fmt.date(m.planned_end)}`}>
                        <div style={{ position: 'absolute', top: 8, height: 12, left: `${pos(m.planned_start)}%`, width: `${Math.max(0.5, pos(m.planned_end) - pos(m.planned_start))}%`, background: tokens.colorNeutralStroke1, borderRadius: 4 }} />
                      </Tooltip>
                    )}
                    {m.actual_start && (
                      <Tooltip relationship="description" content={`Actual ${fmt.date(m.actual_start)} – ${m.actual_end ? fmt.date(m.actual_end) : 'ongoing'}`}>
                        <div style={{ position: 'absolute', top: 24, height: 14, left: `${pos(m.actual_start)}%`, width: `${Math.max(0.5, pos(m.actual_end ?? todayISO()) - pos(m.actual_start))}%`, background: m.status === 'delayed' ? tokens.colorPaletteRedBackground3 : tokens.colorBrandBackground, borderRadius: 4, overflow: 'hidden' }}>
                          <div style={{ width: `${m.progress_pct ?? 0}%`, height: '100%', background: 'rgba(255,255,255,0.35)' }} />
                        </div>
                      </Tooltip>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <Caption1 style={{ marginTop: 8, display: 'block' }}>Grey: planned · Coloured: actual (lighter part = progress) · Red line: today</Caption1>
          </Card>
        )}
      </PageBody>
    </Page>
  )
}
