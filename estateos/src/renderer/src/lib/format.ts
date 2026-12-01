import { formatMoney, formatNumber } from '@shared/money'
import { formatDate, formatBanglaCalendar } from '@shared/bd'
import { enumLabel, label as lbl, type L } from '@shared/schema'
import { useUi } from '../store/ui'
import { useQuery } from '@tanstack/react-query'
import { api } from './api'

export const SETTING_KEYS = ['format.bnDigits', 'format.dateStyle', 'format.banglaCalendar', 'format.weekStartSaturday', 'company.name', 'session.timeoutMin', 'sales.discountApprovalPct']

export function useAppSettings() {
  const session = useUi((s) => s.session)
  return useQuery({ queryKey: ['settings', session?.companyId], queryFn: () => api('settings.get', { keys: SETTING_KEYS }), enabled: !!session, staleTime: 60000 })
}

export function useFmt() {
  const lang = useUi((s) => s.lang)
  const { data } = useAppSettings()
  const bnDigits = lang === 'bn' && !!data?.['format.bnDigits']
  const bnCal = !!data?.['format.banglaCalendar']
  return {
    lang,
    money: (p: number | null | undefined, symbol = true) => formatMoney(p, { bnDigits, symbol }),
    num: (n: number | null | undefined, d = 2) => formatNumber(n, d, bnDigits),
    int: (n: number | null | undefined) => formatNumber(n, 0, bnDigits),
    pct: (n: number | null | undefined) => (n === null || n === undefined ? '' : formatNumber(n, 1, bnDigits) + '%'),
    date: (d: string | null | undefined) => formatDate(d, { bnDigits, bn: lang === 'bn' }),
    dateLong: (d: string | null | undefined) => (d ? formatDate(d, { style: 'long', bn: lang === 'bn', bnDigits }) + (bnCal ? ` · ${formatBanglaCalendar(d)}` : '') : ''),
    enum: (v: string | null | undefined) => enumLabel(v, lang),
    l: (x: L) => lbl(x, lang)
  }
}

export function relTime(iso: string, lang: 'en' | 'bn'): string {
  const d = (Date.now() - new Date(iso).getTime()) / 1000
  const f = (n: number, en: string, bn: string) => (lang === 'bn' ? `${Math.round(n)} ${bn} আগে` : `${Math.round(n)} ${en} ago`)
  if (d < 60) return lang === 'bn' ? 'এইমাত্র' : 'just now'
  if (d < 3600) return f(d / 60, 'min', 'মিনিট')
  if (d < 86400) return f(d / 3600, 'h', 'ঘণ্টা')
  return f(d / 86400, 'd', 'দিন')
}
