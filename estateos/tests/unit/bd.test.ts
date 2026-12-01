import { describe, it, expect } from 'vitest'
import { convertArea, isValidNid, normalizeBdMobile, toBanglaCalendar, fiscalYearLabel, addMonths } from '@shared/bd'

describe('Bangladesh helpers', () => {
  it('converts area units', () => {
    expect(convertArea(1, 'katha', 'sft')).toBe(720)
    expect(convertArea(1, 'bigha', 'katha')).toBe(20)
    expect(convertArea(1, 'acre', 'decimal')).toBe(100)
    expect(convertArea(5, 'katha', 'decimal', 2)).toBe(8.26)
    expect(convertArea(1000, 'sqm', 'sft', 1)).toBe(10763.9)
  })
  it('validates NID and mobile', () => {
    expect(isValidNid('1234567890')).toBe(true)
    expect(isValidNid('1234567890123')).toBe(true)
    expect(isValidNid('12345678901234567')).toBe(true)
    expect(isValidNid('12345')).toBe(false)
    expect(normalizeBdMobile('01711-223344')).toBe('+8801711223344')
    expect(normalizeBdMobile('+8801911223344')).toBe('+8801911223344')
    expect(normalizeBdMobile('০১৮১১২২৩৩৪৪')).toBe('+8801811223344')
    expect(normalizeBdMobile('01211223344')).toBeNull()
  })
  it('computes the Bangla calendar date', () => {
    expect(toBanglaCalendar('2026-04-14')).toEqual({ year: 1433, month: 0, day: 1 })
    expect(toBanglaCalendar('2025-12-16')).toEqual({ year: 1432, month: 8, day: 1 })
    expect(toBanglaCalendar('2026-02-21')).toEqual({ year: 1432, month: 10, day: 8 })
  })
  it('fiscal year and month arithmetic', () => {
    expect(fiscalYearLabel('2025-08-01')).toBe('2025-26')
    expect(fiscalYearLabel('2026-06-30')).toBe('2025-26')
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
  })
})
