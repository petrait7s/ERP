/** Bangladesh-specific helpers: area units, NID/mobile validation, Bangla calendar, dates. */
import { toBanglaDigits, toLatinDigits } from './money'

// ---------------------------------------------------------------- area
export type AreaUnit = 'sft' | 'sqm' | 'katha' | 'bigha' | 'decimal' | 'shatak' | 'acre' | 'ojutangsho'

/** Square feet per unit (Dhaka/standard Bangladesh conventions). */
export const SFT_PER: Record<AreaUnit, number> = {
  sft: 1,
  sqm: 10.7639104,
  katha: 720,
  bigha: 14400,
  decimal: 435.6,
  shatak: 435.6,
  acre: 43560,
  ojutangsho: 43.56
}

export const AREA_UNIT_LABELS: Record<AreaUnit, { en: string; bn: string }> = {
  sft: { en: 'Square feet', bn: 'বর্গফুট' },
  sqm: { en: 'Square metre', bn: 'বর্গমিটার' },
  katha: { en: 'Katha', bn: 'কাঠা' },
  bigha: { en: 'Bigha', bn: 'বিঘা' },
  decimal: { en: 'Decimal', bn: 'ডেসিমেল' },
  shatak: { en: 'Shatak', bn: 'শতাংশ' },
  acre: { en: 'Acre', bn: 'একর' },
  ojutangsho: { en: 'Ojutangsho', bn: 'অযুতাংশ' }
}

export function convertArea(value: number, from: AreaUnit, to: AreaUnit, decimals = 4): number {
  const sft = value * SFT_PER[from]
  const out = sft / SFT_PER[to]
  const f = 10 ** decimals
  return Math.round(out * f) / f
}

// ---------------------------------------------------------------- identity
/** NID is 10 (smart card), 13 (old) or 17 digits (old with birth year). */
export function isValidNid(nid: string | null | undefined): boolean {
  if (!nid) return false
  const d = toLatinDigits(nid).replace(/\s|-/g, '')
  return /^\d+$/.test(d) && [10, 13, 17].includes(d.length)
}

/** Normalise to +8801XXXXXXXXX; returns null if not a valid Bangladeshi mobile number. */
export function normalizeBdMobile(input: string | null | undefined): string | null {
  if (!input) return null
  let d = toLatinDigits(input).replace(/[\s\-()]/g, '')
  if (d.startsWith('+')) d = d.slice(1)
  if (d.startsWith('880')) d = d.slice(3)
  else if (d.startsWith('88')) d = d.slice(2)
  if (d.startsWith('1') && d.length === 10) d = '0' + d
  if (!/^01[3-9]\d{8}$/.test(d)) return null
  return '+88' + d
}

export function isValidBdMobile(input: string | null | undefined): boolean {
  return normalizeBdMobile(input) !== null
}

export function isValidEmail(s: string | null | undefined): boolean {
  return !!s && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)
}

/** bKash/Nagad/Rocket transaction IDs: 8–12 alphanumerics. */
export function isValidMfsTrxId(s: string | null | undefined): boolean {
  return !!s && /^[A-Z0-9]{8,12}$/i.test(s.trim())
}

// ---------------------------------------------------------------- dates
export function todayISO(d = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${dd}`
}

export function parseISODate(s: string): Date {
  const [y, m, d] = s.slice(0, 10).split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function addMonths(iso: string, months: number): string {
  const d = parseISODate(iso)
  const day = d.getDate()
  const t = new Date(d.getFullYear(), d.getMonth() + months, 1)
  const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate()
  t.setDate(Math.min(day, last))
  return todayISO(t)
}

export function addDays(iso: string, days: number): string {
  const d = parseISODate(iso)
  d.setDate(d.getDate() + days)
  return todayISO(d)
}

export function daysBetween(fromIso: string, toIso: string): number {
  const a = parseISODate(fromIso).getTime()
  const b = parseISODate(toIso).getTime()
  return Math.round((b - a) / 86400000)
}

export const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const BN_GREG_MONTHS = [
  'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'
]
export const BN_MONTHS = [
  'বৈশাখ', 'জ্যৈষ্ঠ', 'আষাঢ়', 'শ্রাবণ', 'ভাদ্র', 'আশ্বিন', 'কার্তিক', 'অগ্রহায়ণ', 'পৌষ', 'মাঘ', 'ফাল্গুন', 'চৈত্র'
]

function isGregLeap(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
}

/** Bangladesh revised Bangla calendar (2019): Boishakh 1 = 14 April; first six months 31 days, Falgun 29/30. */
export function toBanglaCalendar(iso: string): { year: number; month: number; day: number } {
  const d = parseISODate(iso)
  const gy = d.getFullYear()
  const start = new Date(gy, 3, 14)
  const year = d >= start ? gy - 593 : gy - 594
  const yearStart = d >= start ? start : new Date(gy - 1, 3, 14)
  // Falgun falls in the Gregorian year after the Bangla year starts; it is 30 days when that year is a leap year.
  const falgunLeap = isGregLeap(yearStart.getFullYear() + 1)
  const lengths = [31, 31, 31, 31, 31, 31, 30, 30, 30, 30, falgunLeap ? 30 : 29, 30]
  let offset = Math.round((d.getTime() - yearStart.getTime()) / 86400000)
  let month = 0
  while (month < 11 && offset >= lengths[month]) {
    offset -= lengths[month]
    month++
  }
  return { year, month, day: offset + 1 }
}

export function formatBanglaCalendar(iso: string): string {
  const b = toBanglaCalendar(iso)
  return toBanglaDigits(`${b.day} ${BN_MONTHS[b.month]} ${b.year}`) + ' বঙ্গাব্দ'
}

export type DateStyle = 'dmy' | 'iso' | 'long'

export function formatDate(
  iso: string | null | undefined,
  opts: { style?: DateStyle; bn?: boolean; bnDigits?: boolean } = {}
): string {
  if (!iso) return ''
  const { style = 'dmy', bn = false, bnDigits = false } = opts
  const d = parseISODate(iso)
  if (Number.isNaN(d.getTime())) return iso
  let s: string
  if (style === 'iso') s = iso.slice(0, 10)
  else if (style === 'long')
    s = `${d.getDate()} ${(bn ? BN_GREG_MONTHS : EN_MONTHS)[d.getMonth()]} ${d.getFullYear()}`
  else s = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
  return bnDigits ? toBanglaDigits(s) : s
}

/** Bangladesh fiscal year (July–June) label for a date: 2025-08-01 → "2025-26" */
export function fiscalYearLabel(iso: string): string {
  const d = parseISODate(iso)
  const y = d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`
}

export const PAYMENT_METHODS = ['cash', 'cheque', 'bank_transfer', 'bkash', 'nagad', 'rocket', 'card', 'pay_order'] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]
