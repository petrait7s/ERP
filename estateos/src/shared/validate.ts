/** Field-level validation driven by the entity registry. Used by the renderer (instant feedback) and main (authoritative). */
import type { EntityDef, FieldDef } from './schema/types'
import { storedFields } from './schema'
import { isValidBdMobile, isValidEmail, isValidNid } from './bd'

export type FieldErrors = Record<string, string>

export function isEmpty(v: unknown): boolean {
  return v === null || v === undefined || (typeof v === 'string' && v.trim() === '')
}

export function validateField(f: FieldDef, v: unknown, lang: 'en' | 'bn' = 'en'): string | null {
  const bn = lang === 'bn'
  if (f.required && isEmpty(v) && !f.readonly && !f.hidden && f.type !== 'bool') return bn ? 'আবশ্যক' : 'Required'
  if (isEmpty(v)) return null
  switch (f.type) {
    case 'phone':
      return isValidBdMobile(String(v)) ? null : bn ? 'সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX)' : 'Enter a valid Bangladeshi mobile (01XXXXXXXXX)'
    case 'nid':
      return isValidNid(String(v)) ? null : bn ? 'এনআইডি ১০, ১৩ বা ১৭ অঙ্কের হতে হবে' : 'NID must be 10, 13 or 17 digits'
    case 'email':
      return isValidEmail(String(v)) ? null : bn ? 'সঠিক ইমেইল দিন' : 'Enter a valid email'
    case 'int':
    case 'money': {
      const n = Number(v)
      if (!Number.isFinite(n) || !Number.isInteger(n)) return bn ? 'সংখ্যা দিন' : 'Enter a whole number'
      if (f.type === 'money' && Math.abs(n) > 9e15) return bn ? 'পরিমাণ অনেক বড়' : 'Amount too large'
      if (f.min !== undefined && n < f.min) return (bn ? 'সর্বনিম্ন ' : 'Minimum ') + f.min
      if (f.max !== undefined && n > f.max) return (bn ? 'সর্বোচ্চ ' : 'Maximum ') + f.max
      return null
    }
    case 'number':
    case 'percent': {
      const n = Number(v)
      if (!Number.isFinite(n)) return bn ? 'সংখ্যা দিন' : 'Enter a number'
      if (f.type === 'percent' && (n < -100 || n > 100)) return bn ? '০–১০০ এর মধ্যে দিন' : 'Must be between 0 and 100'
      return null
    }
    case 'date':
      return /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? null : bn ? 'সঠিক তারিখ দিন' : 'Enter a valid date'
    case 'enum':
      return f.options && !f.options.includes(String(v)) ? (bn ? 'অবৈধ মান' : 'Invalid value') : null
    default:
      return null
  }
}

export function validateRecord(e: EntityDef, data: Record<string, unknown>, lang: 'en' | 'bn' = 'en'): FieldErrors {
  const errors: FieldErrors = {}
  for (const f of storedFields(e)) {
    if (f.hidden && !f.required) continue
    const msg = validateField(f, data[f.name], lang)
    if (msg) errors[f.name] = msg
  }
  return errors
}
