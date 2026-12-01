import { describe, it, expect } from 'vitest'
import { parseMoney, formatMoney, groupLakh, amountInWordsBn, amountInWordsEn, mulQty, percentOf, splitEven, splitByWeights, toBanglaDigits, intToWordsBn } from '@shared/money'

describe('money', () => {
  it('parses user input to paisa without float errors', () => {
    expect(parseMoney('12,34,567.50')).toBe(123456750)
    expect(parseMoney('৳ 5,00,000')).toBe(50000000)
    expect(parseMoney('১২৩.৫')).toBe(12350)
    expect(parseMoney('0.1')).toBe(10)
    expect(parseMoney('0.105')).toBe(11)
    expect(parseMoney('(100)')).toBe(-10000)
    expect(parseMoney('abc')).toBeNull()
    expect(parseMoney('')).toBeNull()
    expect(parseMoney(0.1 + 0.2)).toBe(30)
  })
  it('formats with lakh/crore grouping', () => {
    expect(groupLakh('123456789')).toBe('12,34,56,789')
    expect(formatMoney(1234567889)).toBe('৳1,23,45,678.89')
    expect(formatMoney(-50000, { parens: true })).toBe('(৳500.00)')
    expect(formatMoney(100000, { bnDigits: true })).toBe(toBanglaDigits('৳1,000.00'))
  })
  it('multiplies area by rate and percentages with half-up rounding', () => {
    expect(mulQty(1250.5, 950000)).toBe(1187975000)
    expect(mulQty(3, 333)).toBe(999)
    expect(percentOf(100000, 7.5)).toBe(7500)
    expect(percentOf(333, 10)).toBe(33)
    expect(percentOf(335, 10)).toBe(34)
  })
  it('splits amounts exactly', () => {
    const p = splitEven(1000001, 3)
    expect(p.reduce((a, b) => a + b, 0)).toBe(1000001)
    expect(Math.max(...p) - Math.min(...p)).toBeLessThanOrEqual(1)
    const w = splitByWeights(1000000, [15, 10, 15, 15, 15, 10, 15, 5])
    expect(w.reduce((a, b) => a + b, 0)).toBe(1000000)
  })
  it('writes amounts in Bangla and English words', () => {
    expect(amountInWordsBn(50000000)).toBe('পাঁচ লক্ষ টাকা মাত্র')
    expect(intToWordsBn(125)).toBe('এক শত পঁচিশ')
    expect(amountInWordsBn(1234567850)).toBe('এক কোটি তেইশ লক্ষ পঁয়তাল্লিশ হাজার ছয় শত আটাত্তর টাকা পঞ্চাশ পয়সা মাত্র')
    expect(amountInWordsEn(52000050)).toBe('Taka Five Lakh Twenty Thousand and Fifty Paisa Only')
    expect(amountInWordsEn(100)).toBe('Taka One Only')
    expect(amountInWordsEn(0)).toBe('Taka Zero Only')
    expect(amountInWordsEn(1234500000000)).toBe('Taka One Thousand Two Hundred Thirty-Four Crore Fifty Lakh Only')
  })
})
