import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { makeStyles, tokens, Title3, Text, Button, Dialog, DialogSurface, DialogBody, DialogTitle, DialogContent, DialogActions, Caption1, Badge, type BadgeProps } from '@fluentui/react-components'
import { DocumentAdd48Regular, Search48Regular } from '@fluentui/react-icons'
import { useTranslation } from 'react-i18next'
import { enumLabel } from '@shared/schema'
import { useUi } from '../store/ui'

const useStyles = makeStyles({
  header: { display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 16px 8px', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, flexWrap: 'wrap', background: tokens.colorNeutralBackground1 },
  titleWrap: { display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: '1 1 auto' },
  page: { height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 },
  body: { flex: 1, overflow: 'auto', padding: '16px', minHeight: 0 },
  empty: { display: 'grid', placeItems: 'center', gap: '10px', padding: '56px 24px', textAlign: 'center', color: tokens.colorNeutralForeground3 },
  card: { minWidth: 0, background: tokens.colorNeutralBackground1, border: `1px solid ${tokens.colorNeutralStroke2}`, borderRadius: '8px', padding: 'var(--eos-pad)', boxShadow: tokens.shadow2 }
})

export function Page({ children }: { children: ReactNode }) {
  return <div className={`${useStyles().page} fade-in`}>{children}</div>
}

export function PageHeader({ icon, title, subtitle, badge, commands }: { icon?: ReactNode; title: ReactNode; subtitle?: ReactNode; badge?: ReactNode; commands?: ReactNode }) {
  const s = useStyles()
  return (
    <div className={s.header}>
      <div className={s.titleWrap}>
        {icon}
        <div style={{ minWidth: 0 }}>
          <Title3 style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'block' }}>{title}</Title3>
          {subtitle && <Caption1 style={{ color: tokens.colorNeutralForeground3 }}>{subtitle}</Caption1>}
        </div>
        {badge}
      </div>
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>{commands}</div>
    </div>
  )
}

export function PageBody({ children, pad = true, style }: { children: ReactNode; pad?: boolean; style?: React.CSSProperties }) {
  return <div className={useStyles().body} style={{ ...(pad ? {} : { padding: 0 }), ...style }}>{children}</div>
}

export function Card({ children, title, style, actions }: { children: ReactNode; title?: ReactNode; style?: React.CSSProperties; actions?: ReactNode }) {
  return (
    <div className={useStyles().card} style={style}>
      {(title || actions) && (
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 10 }}>
          <Text weight="semibold" style={{ flex: 1 }}>{title}</Text>
          {actions}
        </div>
      )}
      {children}
    </div>
  )
}

export function EmptyState({ filtered, onCreate, onClear, title, body }: { filtered?: boolean; onCreate?: () => void; onClear?: () => void; title?: string; body?: string }) {
  const { t } = useTranslation()
  return (
    <div className={useStyles().empty}>
      {filtered ? <Search48Regular /> : <DocumentAdd48Regular />}
      <Title3 style={{ color: tokens.colorNeutralForeground2 }}>{title ?? (filtered ? t('common.noResults') : t('empty.title'))}</Title3>
      <Text>{body ?? (filtered ? t('empty.filtered') : t('empty.body'))}</Text>
      {filtered && onClear && <Button onClick={onClear}>{t('empty.clear')}</Button>}
      {!filtered && onCreate && (
        <Button appearance="primary" onClick={onCreate}>
          {t('common.new')}
        </Button>
      )}
    </div>
  )
}

export function Skeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div style={{ display: 'grid', gap: 10, padding: 16 }}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton" style={{ height: 22, width: `${90 - (i % 3) * 15}%` }} />
      ))}
    </div>
  )
}

const STATUS_COLOR: Record<string, BadgeProps['color']> = {
  draft: 'subtle', pending: 'warning', pending_approval: 'warning', approved: 'informative', posted: 'success', paid: 'success', active: 'brand', completed: 'success',
  cancelled: 'danger', rejected: 'danger', reversed: 'danger', bounced: 'danger', overdue: 'danger', available: 'success', hold: 'warning', booked: 'brand',
  sold: 'informative', landowner: 'important', blocked: 'subtle', partial: 'warning', partially_paid: 'warning', due: 'informative', open: 'warning',
  in_progress: 'brand', delayed: 'danger', expired: 'danger', handed_over: 'success', refunded: 'subtle', closed: 'subtle', resolved: 'success', in_hand: 'warning',
  cleared: 'success', deposited: 'informative', pending_milestone: 'subtle', fail: 'danger', pass: 'success', critical: 'danger', high: 'danger', medium: 'warning', low: 'subtle'
}

export function StatusBadge({ value }: { value?: string | null }) {
  const lang = useUi((s) => s.lang)
  if (!value) return null
  return (
    <Badge appearance="tint" color={STATUS_COLOR[value] ?? 'informative'} shape="rounded">
      {enumLabel(value, lang)}
    </Badge>
  )
}

// ------------------------------------------------------------------ confirm dialog
type ConfirmOpts = { title?: string; body: string; confirmLabel?: string; danger?: boolean }
const ConfirmCtx = createContext<(o: ConfirmOpts) => Promise<boolean>>(async () => false)

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const [state, setState] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null)
  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setState({ ...o, resolve })), [])
  const done = (v: boolean) => {
    state?.resolve(v)
    setState(null)
  }
  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      <Dialog open={!!state} onOpenChange={(_, d) => !d.open && done(false)}>
        <DialogSurface style={{ maxWidth: 460 }}>
          <DialogBody>
            <DialogTitle>{state?.title ?? t('common.confirm')}</DialogTitle>
            <DialogContent>{state?.body}</DialogContent>
            <DialogActions>
              <Button onClick={() => done(false)}>{t('common.cancel')}</Button>
              <Button appearance="primary" autoFocus onClick={() => done(true)} style={state?.danger ? { background: tokens.colorPaletteRedBackground3 } : undefined}>
                {state?.confirmLabel ?? t('common.confirm')}
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </ConfirmCtx.Provider>
  )
}

export const useConfirm = () => useContext(ConfirmCtx)
