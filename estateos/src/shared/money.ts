/**
 * The single audited money utility. All money in EstateOS is an integer number of paisa (1 taka = 100 paisa).
 * Never use floating point for money: every function here takes and returns integer paisa.
 * Safe range: Number.MAX_SAFE_INTEGER paisa ≈ ৳90 trillion.
 */

export type Paisa = number

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯']

export function assertPaisa(v: number, label = 'amount'): Paisa {
  if (!Number.isSafeInteger(v)) throw new Error(`${label} must be an integer number of paisa, got ${v}`)
  return v
}

/** Round half away from zero to an integer. Used only at the boundary where a fractional value becomes paisa. */
export function roundHalfUp(v: number): number {
  const r = Math.sign(v) * Math.round(Math.abs(v) + Number.EPSILON * Math.abs(v))
  return r === 0 ? 0 : r
}

/**
 * Parse user input ("12,34,567.50", "৳ 5,00,000", "১২৩.৫") into paisa. Uses string arithmetic, no float rounding.
 * Returns null for empty/invalid input.
 */
export function parseMoney(input: string | number | null | undefined): Paisa | null {
  if (input === null || input === undefined) return null
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null
    return parseMoney(input.toFixed(2))
  }
  let s = toLatinDigits(String(input)).replace(/[৳,\s]|tk\.?|bdt/gi, '').trim()
  if (s === '') return null
  let neg = false
  if (s.startsWith('(') && s.endsWith(')')) {
    neg = true
    s = s.slice(1, -1)
  }
  if (s.startsWith('-')) {
    neg = !neg
    s = s.slice(1)
  }
  if (!/^\d*(\.\d*)?$/.test(s) || s === '.') return null
  const [whole = '0', frac = ''] = s.split('.')
  const f2 = (frac + '00').slice(0, 2)
  const third = frac.length > 2 ? Number(frac[2]) : 0
  let p = Number(whole || '0') * 100 + Number(f2)
  if (third >= 5) p += 1
  if (!Number.isSafeInteger(p)) return null
  return neg ? -p : p
}

/** Taka (may be fractional, from user/config) to paisa. Prefer parseMoney for strings. */
export function takaToPaisa(taka: number): Paisa {
  return parseMoney(taka) ?? 0
}

export function paisaToTakaString(p: Paisa): string {
  const neg = p < 0
  const a = Math.abs(p)
  const s = `${Math.floor(a / 100)}.${String(a % 100).padStart(2, '0')}`
  return neg ? '-' + s : s
}

export function sum(values: Array<Paisa | null | undefined>): Paisa {
  let t = 0
  for (const v of values) t += v ?? 0
  return assertPaisa(t, 'sum')
}

/** quantity (may be fractional, e.g. 1250.5 sft) × rate (paisa per unit) → paisa, rounded half up. */
export function mulQty(qty: number, ratePaisa: Paisa): Paisa {
  // Scale qty to 4 decimals as an integer to avoid float drift, then round once.
  const q = Math.round(qty * 10000)
  return roundHalfUp((q * ratePaisa) / 10000)
}

/** percent (e.g. 7.5 for 7.5%) of an amount → paisa, rounded half up. */
export function percentOf(amount: Paisa, percent: number): Paisa {
  const bp = Math.round(percent * 10000) // percent with 4 decimals as integer
  return roundHalfUp((amount * bp) / 1000000)
}

/** Split an amount into n parts that differ by at most 1 paisa and sum exactly to the amount (remainder goes to the first parts). */
export function splitEven(amount: Paisa, n: number): Paisa[] {
  if (n <= 0) return []
  const base = Math.trunc(amount / n)
  let rem = amount - base * n
  const out: Paisa[] = []
  for (let i = 0; i < n; i++) {
    let v = base
    if (rem > 0) {
      v += 1
      rem -= 1
    } else if (rem < 0) {
      v -= 1
      rem += 1
    }
    out.push(v)
  }
  return out
}

/** Split an amount by weights (e.g. percentages), exact sum, largest-remainder method. */
export function splitByWeights(amount: Paisa, weights: number[]): Paisa[] {
  const total = weights.reduce((a, b) => a + b, 0)
  if (total <= 0) return weights.map(() => 0)
  const raw = weights.map((w) => (amount * w) / total)
  const floored = raw.map((r) => Math.floor(r))
  let rem = amount - floored.reduce((a, b) => a + b, 0)
  const order = raw.map((r, i) => ({ i, f: r - Math.floor(r) })).sort((a, b) => b.f - a.f)
  for (let k = 0; rem > 0 && k < order.length; k++, rem--) floored[order[k].i] += 1
  return floored
}

export function toLatinDigits(s: string): string {
  return s.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)))
}

export function toBanglaDigits(s: string): string {
  return s.replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)])
}

/** Group an integer string in the South-Asian (lakh/crore) style: 1234567 → 12,34,567 */
export function groupLakh(intStr: string): string {
  if (intStr.length <= 3) return intStr
  const last3 = intStr.slice(-3)
  let rest = intStr.slice(0, -3)
  const parts: string[] = []
  while (rest.length > 2) {
    parts.unshift(rest.slice(-2))
    rest = rest.slice(0, -2)
  }
  if (rest) parts.unshift(rest)
  return parts.join(',') + ',' + last3
}

export interface FormatMoneyOptions {
  symbol?: boolean
  bnDigits?: boolean
  decimals?: boolean
  /** Show negative values in parentheses (accounting style). */
  parens?: boolean
}

/** Format paisa as taka with lakh/crore grouping: 123456789 paisa → "৳12,34,567.89" */
export function formatMoney(p: Paisa | null | undefined, opts: FormatMoneyOptions = {}): string {
  if (p === null || p === undefined || Number.isNaN(p)) return ''
  const { symbol = true, bnDigits = false, decimals = true, parens = false } = opts
  const neg = p < 0
  const a = Math.abs(p)
  const whole = groupLakh(String(Math.floor(a / 100)))
  let s = decimals ? `${whole}.${String(a % 100).padStart(2, '0')}` : whole
  if (symbol) s = '৳' + s
  if (neg) s = parens ? `(${s})` : '-' + s
  return bnDigits ? toBanglaDigits(s) : s
}

/** Format a plain number (quantity, area) with lakh grouping and fixed decimals. */
export function formatNumber(n: number | null | undefined, decimals = 2, bnDigits = false): string {
  if (n === null || n === undefined || Number.isNaN(n)) return ''
  const neg = n < 0
  const fixed = Math.abs(n).toFixed(decimals)
  const [w, f] = fixed.split('.')
  let s = groupLakh(w) + (f ? '.' + f : '')
  if (neg) s = '-' + s
  return bnDigits ? toBanglaDigits(s) : s
}

// ---------------------------------------------------------------- amount in words

const EN_ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen',
  'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'
]
const EN_TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

function en99(n: number): string {
  if (n < 20) return EN_ONES[n]
  return EN_TENS[Math.floor(n / 10)] + (n % 10 ? '-' + EN_ONES[n % 10] : '')
}

function en999(n: number): string {
  const h = Math.floor(n / 100)
  const r = n % 100
  return [h ? EN_ONES[h] + ' Hundred' : '', r ? en99(r) : ''].filter(Boolean).join(' ')
}

/** Integer to English words in the Bangladeshi (crore/lakh) system. */
export function intToWordsEn(n: number): string {
  if (n === 0) return 'Zero'
  const parts: string[] = []
  const crore = Math.floor(n / 10000000)
  n %= 10000000
  const lakh = Math.floor(n / 100000)
  n %= 100000
  const thousand = Math.floor(n / 1000)
  n %= 1000
  if (crore) parts.push(intToWordsEn(crore) + ' Crore')
  if (lakh) parts.push(en99(lakh) + ' Lakh')
  if (thousand) parts.push(en99(thousand) + ' Thousand')
  if (n) parts.push(en999(n))
  return parts.join(' ')
}

const BN_0_99 = (
  'শূন্য এক দুই তিন চার পাঁচ ছয় সাত আট নয় দশ এগারো বারো তেরো চৌদ্দ পনেরো ষোলো সতেরো আঠারো উনিশ বিশ একুশ বাইশ তেইশ চব্বিশ ' +
  'পঁচিশ ছাব্বিশ সাতাশ আটাশ ঊনত্রিশ ত্রিশ একত্রিশ বত্রিশ তেত্রিশ চৌত্রিশ পঁয়ত্রিশ ছত্রিশ সাঁইত্রিশ আটত্রিশ ঊনচল্লিশ চল্লিশ ' +
  'একচল্লিশ বিয়াল্লিশ তেতাল্লিশ চুয়াল্লিশ পঁয়তাল্লিশ ছেচল্লিশ সাতচল্লিশ আটচল্লিশ ঊনপঞ্চাশ পঞ্চাশ একান্ন বায়ান্ন তিপ্পান্ন চুয়ান্ন ' +
  'পঞ্চান্ন ছাপ্পান্ন সাতান্ন আটান্ন ঊনষাট ষাট একষট্টি বাষট্টি তেষট্টি চৌষট্টি পঁয়ষট্টি ছেষট্টি সাতষট্টি আটষট্টি ঊনসত্তর সত্তর ' +
  'একাত্তর বাহাত্তর তিয়াত্তর চুয়াত্তর পঁচাত্তর ছিয়াত্তর সাতাত্তর আটাত্তর ঊনআশি আশি একাশি বিরাশি তিরাশি চুরাশি পঁচাশি ছিয়াশি ' +
  'সাতাশি আটাশি ঊননব্বই নব্বই একানব্বই বিরানব্বই তিরানব্বই চুরানব্বই পঁচানব্বই ছিয়ানব্বই সাতানব্বই আটানব্বই নিরানব্বই'
).split(' ')

/** Integer to Bangla words: 500000 → "পাঁচ লক্ষ" */
export function intToWordsBn(n: number): string {
  if (n === 0) return BN_0_99[0]
  const parts: string[] = []
  const crore = Math.floor(n / 10000000)
  n %= 10000000
  const lakh = Math.floor(n / 100000)
  n %= 100000
  const thousand = Math.floor(n / 1000)
  n %= 1000
  const hundred = Math.floor(n / 100)
  n %= 100
  if (crore) parts.push(intToWordsBn(crore) + ' কোটি')
  if (lakh) parts.push(BN_0_99[lakh] + ' লক্ষ')
  if (thousand) parts.push(BN_0_99[thousand] + ' হাজার')
  if (hundred) parts.push(BN_0_99[hundred] + ' শত')
  if (n) parts.push(BN_0_99[n])
  return parts.join(' ')
}

/** "Taka Five Lakh Twenty Thousand and Fifty Paisa Only" */
export function amountInWordsEn(p: Paisa): string {
  const neg = p < 0
  const a = Math.abs(p)
  const taka = Math.floor(a / 100)
  const paisa = a % 100
  let s = 'Taka ' + intToWordsEn(taka)
  if (paisa) s += ' and ' + en99(paisa) + ' Paisa'
  return (neg ? 'Minus ' : '') + s + ' Only'
}

/** "পাঁচ লক্ষ টাকা মাত্র" */
export function amountInWordsBn(p: Paisa): string {
  const neg = p < 0
  const a = Math.abs(p)
  const taka = Math.floor(a / 100)
  const paisa = a % 100
  let s = intToWordsBn(taka) + ' টাকা'
  if (paisa) s += ' ' + BN_0_99[paisa] + ' পয়সা'
  return (neg ? 'ঋণাত্মক ' : '') + s + ' মাত্র'
}
