import { useEffect, useRef, useState } from 'react'
import { Input, Textarea, Checkbox, Dropdown, Option, Combobox, Field, Button, tokens, Image, Caption1, Tooltip } from '@fluentui/react-components'
import { Open16Regular, Image20Regular, Dismiss16Regular } from '@fluentui/react-icons'
import { useQuery } from '@tanstack/react-query'
import type { FieldDef } from '@shared/schema'
import { ENTITY_MAP, enumLabel, label as lbl } from '@shared/schema'
import type { Filter, LookupItem, Row } from '@shared/ipc'
import { parseMoney, paisaToTakaString, formatMoney } from '@shared/money'
import { normalizeBdMobile } from '@shared/bd'
import { api } from '../lib/api'
import { useUi } from '../store/ui'

export function MoneyInput({ value, onChange, disabled, placeholder, size, ariaLabel }: { value: number | null | undefined; onChange: (v: number | null) => void; disabled?: boolean; placeholder?: string; size?: 'small' | 'medium'; ariaLabel?: string }) {
  const [text, setText] = useState('')
  const [focus, setFocus] = useState(false)
  useEffect(() => {
    if (!focus) setText(value === null || value === undefined ? '' : formatMoney(value, { symbol: false }))
  }, [value, focus])
  return (
    <Input
      aria-label={ariaLabel}
      size={size}
      disabled={disabled}
      placeholder={placeholder}
      contentBefore={<span style={{ color: tokens.colorNeutralForeground3 }}>৳</span>}
      input={{ style: { textAlign: 'right', fontVariantNumeric: 'tabular-nums' } }}
      value={text}
      onFocus={() => {
        setFocus(true)
        setText(value === null || value === undefined ? '' : paisaToTakaString(value).replace(/\.00$/, ''))
      }}
      onChange={(_, d) => {
        setText(d.value)
        onChange(parseMoney(d.value))
      }}
      onBlur={() => setFocus(false)}
    />
  )
}

export function NumberInput({ value, onChange, disabled, int, size, ariaLabel }: { value: number | null | undefined; onChange: (v: number | null) => void; disabled?: boolean; int?: boolean; size?: 'small' | 'medium'; ariaLabel?: string }) {
  const [text, setText] = useState(value === null || value === undefined ? '' : String(value))
  useEffect(() => {
    const n = text === '' ? null : Number(text.replace(/,/g, ''))
    if (n !== value) setText(value === null || value === undefined ? '' : String(value))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])
  return (
    <Input
      aria-label={ariaLabel}
      size={size}
      disabled={disabled}
      inputMode="decimal"
      input={{ style: { textAlign: 'right', fontVariantNumeric: 'tabular-nums' } }}
      value={text}
      onChange={(_, d) => {
        const v = d.value.replace(/[০-৯]/g, (c) => String('০১২৩৪৫৬৭৮৯'.indexOf(c)))
        if (!/^-?[\d,]*\.?\d*$/.test(v)) return
        setText(v)
        const n = v === '' || v === '-' ? null : Number(v.replace(/,/g, ''))
        onChange(n === null || Number.isNaN(n) ? null : int ? Math.round(n) : n)
      }}
    />
  )
}

/** Async searchable picker for a referenced entity. */
export function RefPicker({ entity, value, label, onChange, filters, disabled, size, onOpen, ariaLabel }: { entity: string; value: string | null | undefined; label?: string; onChange: (id: string | null, item?: LookupItem) => void; filters?: Filter[]; disabled?: boolean; size?: 'small' | 'medium'; onOpen?: () => void; ariaLabel?: string }) {
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(label ?? '')
  const timer = useRef<number>()
  const [debounced, setDebounced] = useState('')
  useEffect(() => setText(label ?? ''), [label, value])
  useEffect(() => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setDebounced(search), 180)
  }, [search])
  const key = JSON.stringify(filters ?? [])
  const q = useQuery({ queryKey: ['lookup', entity, debounced, key], queryFn: () => api('entity.lookup', { entity, search: debounced || undefined, filters, limit: 50 }), enabled: open, staleTime: 10000 })
  const resolved = useQuery({ queryKey: ['lookup-id', entity, value], queryFn: () => api('entity.lookup', { entity, ids: [value!] }), enabled: !!value && !label, staleTime: 60000 })
  const shown = label ?? resolved.data?.[0]?.label ?? ''
  useEffect(() => {
    if (!open) setText(shown)
  }, [shown, open])
  return (
    <div style={{ display: 'flex', gap: 2, minWidth: 0 }}>
      <Combobox
        aria-label={ariaLabel}
        size={size}
        disabled={disabled}
        freeform
        style={{ flex: 1, minWidth: 0 }}
        input={{ style: { minWidth: 0 } }}
        value={open ? text : shown}
        selectedOptions={value ? [value] : []}
        placeholder="Search…"
        clearable={!disabled}
        onOpenChange={(_, d) => {
          setOpen(d.open)
          if (d.open) {
            setText('')
            setSearch('')
          }
        }}
        onInput={(e) => {
          const v = (e.target as HTMLInputElement).value
          setText(v)
          setSearch(v)
        }}
        onOptionSelect={(_, d) => {
          const id = d.optionValue ?? null
          const item = q.data?.find((x) => x.id === id)
          onChange(id, item)
          setText(item?.label ?? '')
        }}
      >
        {(q.data ?? []).map((it) => (
          <Option key={it.id} value={it.id} text={it.label}>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span>{it.label}</span>
              {it.sub && <Caption1 style={{ color: tokens.colorNeutralForeground3 }}>{it.sub}</Caption1>}
            </div>
          </Option>
        ))}
        {q.data && !q.data.length && <Option value="" disabled text="">No matches</Option>}
      </Combobox>
      {value && onOpen && (
        <Tooltip content="Open" relationship="label">
          <Button size={size} appearance="subtle" icon={<Open16Regular />} onClick={onOpen} />
        </Tooltip>
      )}
    </div>
  )
}

export function ImageInput({ value, onChange, disabled }: { value: string | null | undefined; onChange: (v: string | null) => void; disabled?: boolean }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      {value ? <Image src={value} height={56} style={{ maxWidth: 140, objectFit: 'contain', borderRadius: 6, border: `1px solid ${tokens.colorNeutralStroke2}` }} /> : <div style={{ width: 56, height: 56, display: 'grid', placeItems: 'center', borderRadius: 6, border: `1px dashed ${tokens.colorNeutralStroke1}` }}><Image20Regular /></div>}
      <Button size="small" disabled={disabled} onClick={async () => { const v = await api('image.pick'); if (v) onChange(v) }}>Choose…</Button>
      {value && <Button size="small" appearance="subtle" icon={<Dismiss16Regular />} disabled={disabled} onClick={() => onChange(null)} />}
    </div>
  )
}

/** Resolve ref filters (e.g. building filtered by the record's project). */
export function refFiltersFor(f: FieldDef, record: Row): Filter[] | undefined {
  if (!f.refFilter) return undefined
  const out: Filter[] = []
  for (const [target, src] of Object.entries(f.refFilter)) if (record[src]) out.push({ field: target, op: 'eq', value: record[src] })
  return out.length ? out : undefined
}

export function refTarget(f: FieldDef, record: Row): string | undefined {
  return f.refFrom ? f.refMap?.[record[f.refFrom]] : f.ref
}

export interface FieldInputProps {
  field: FieldDef
  value: unknown
  record: Row
  onChange: (v: unknown, extra?: { label?: string }) => void
  disabled?: boolean
  label?: string
  size?: 'small' | 'medium'
  bare?: boolean
}

/** One input for a registry field. */
export function FieldInput({ field: f, value, record, onChange, disabled, label, size, bare }: FieldInputProps) {
  const lang = useUi((s) => s.lang)
  const openTab = useUi((s) => s.openTab)
  const ro = disabled || f.readonly
  const al = lbl(f.label, lang)
  switch (f.type) {
    case 'longtext':
      return <Textarea aria-label={al} disabled={ro} value={(value as string) ?? ''} onChange={(_, d) => onChange(d.value)} resize="vertical" rows={bare ? 1 : 3} />
    case 'money':
      return <MoneyInput ariaLabel={al} size={size} disabled={ro} value={value as number} onChange={onChange} />
    case 'int':
      return <NumberInput ariaLabel={al} size={size} int disabled={ro} value={value as number} onChange={onChange} />
    case 'number':
    case 'percent':
      return <NumberInput ariaLabel={al} size={size} disabled={ro} value={value as number} onChange={onChange} />
    case 'date':
      return <Input aria-label={al} size={size} type="date" disabled={ro} value={(value as string) ?? ''} onChange={(_, d) => onChange(d.value || null)} />
    case 'datetime':
      return <Input aria-label={al} size={size} disabled value={value ? new Date(value as string).toLocaleString() : ''} />
    case 'bool':
      return <Checkbox aria-label={al} disabled={ro} checked={!!value} onChange={(_, d) => onChange(!!d.checked)} label={bare ? undefined : undefined} />
    case 'enum':
      return (
        <Dropdown aria-label={al} size={size} disabled={ro} value={value ? enumLabel(value as string, lang) : ''} selectedOptions={value ? [value as string] : []} onOptionSelect={(_, d) => onChange(d.optionValue ?? null)} style={{ minWidth: 0 }} clearable={!f.required && !ro}>
          {(f.options ?? []).map((o) => (
            <Option key={o} value={o}>
              {enumLabel(o, lang)}
            </Option>
          ))}
        </Dropdown>
      )
    case 'ref': {
      const target = refTarget(f, record)
      if (!target || !ENTITY_MAP[target]) return <Input aria-label={al} size={size} disabled placeholder={f.refFrom ? 'Choose the type first' : ''} />
      return <RefPicker ariaLabel={al} size={size} entity={target} value={value as string} label={label} disabled={ro} filters={refFiltersFor(f, record)} onChange={(id, it) => onChange(id, { label: it?.label })} onOpen={bare ? undefined : () => openTab({ kind: 'record', entity: target, recordId: value as string, title: label ?? target })} />
    }
    case 'image':
      return <ImageInput value={value as string} onChange={onChange} disabled={ro} />
    case 'phone':
      return <Input aria-label={al} size={size} disabled={ro} value={(value as string) ?? ''} placeholder="01XXXXXXXXX" onChange={(_, d) => onChange(d.value)} onBlur={() => { const n = normalizeBdMobile(value as string); if (n && n !== value) onChange(n) }} />
    default:
      return <Input aria-label={al} size={size} disabled={ro} type={f.type === 'email' ? 'email' : 'text'} value={(value as string) ?? ''} onChange={(_, d) => onChange(d.value)} />
  }
}

export function LabeledField(props: FieldInputProps & { error?: string; span?: number }) {
  const lang = useUi((s) => s.lang)
  const f = props.field
  if (f.type === 'bool')
    return (
      <div style={{ gridColumn: `span ${props.span ?? f.span ?? 1}`, display: 'flex', alignItems: 'flex-end', paddingBottom: 4 }}>
        <Checkbox disabled={props.disabled || f.readonly} checked={!!props.value} onChange={(_, d) => props.onChange(!!d.checked)} label={lbl(f.label, lang)} />
      </div>
    )
  return (
    <Field label={lbl(f.label, lang)} required={f.required && !f.readonly} validationMessage={props.error} validationState={props.error ? 'error' : 'none'} hint={f.help ? lbl(f.help, lang) : undefined} style={{ gridColumn: `span ${props.span ?? f.span ?? 1}`, minWidth: 0 }}>
      <FieldInput {...props} />
    </Field>
  )
}
