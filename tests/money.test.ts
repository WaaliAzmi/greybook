import { describe, expect, it } from 'vitest'
import {
  formatAmount,
  formatBalance,
  formatMeters,
  formatRs,
  parseMeters,
  parseMoney,
  parsePercent,
  splitBalance,
  toEditText
} from '@shared/money'

describe('parsing typed numbers', () => {
  it('parses to exact integers', () => {
    expect(parseMoney('145.5')).toBe(14550)
    expect(parseMoney('145.50')).toBe(14550)
    expect(parseMoney('0.1')).toBe(10)
    expect(parseMoney('1,250,000')).toBe(125000000)
    expect(parseMoney('.5')).toBe(50)
    expect(parseMoney('7.')).toBe(700)
    expect(parseMeters('1250.25')).toBe(125025)
    expect(parsePercent('5')).toBe(500)
    expect(parsePercent('17.5')).toBe(1750)
  })
  it('rejects invalid input', () => {
    expect(parseMoney('')).toBeNull()
    expect(parseMoney('abc')).toBeNull()
    expect(parseMoney('-5')).toBeNull()
    expect(parseMoney('1.234')).toBeNull() // too many decimals
    expect(parseMoney('1e5')).toBeNull()
    expect(parseMoney('.')).toBeNull()
  })
})

describe('Rs formatting', () => {
  it('groups with commas and always shows 2 decimals', () => {
    expect(formatAmount(0)).toBe('0.00')
    expect(formatAmount(5)).toBe('0.05')
    expect(formatAmount(14550)).toBe('145.50')
    expect(formatAmount(125000050)).toBe('1,250,000.50')
    expect(formatRs(125000050)).toBe('Rs 1,250,000.50')
    expect(formatRs(-500)).toBe('-Rs 5.00')
  })
  it('formats meters', () => {
    expect(formatMeters(125025)).toBe('1,250.25')
  })
  it('edit text has no grouping and trims trailing zeros', () => {
    expect(toEditText(14550)).toBe('145.5')
    expect(toEditText(14500)).toBe('145')
    expect(toEditText(125000000)).toBe('1250000')
    expect(toEditText(0)).toBe('0')
    expect(toEditText(null)).toBe('')
  })
})

describe('Dr / Cr balances', () => {
  it('positive is Dr, negative is Cr', () => {
    expect(splitBalance(1000)).toEqual({ amountPaisa: 1000, side: 'Dr' })
    expect(splitBalance(-1000)).toEqual({ amountPaisa: 1000, side: 'Cr' })
    expect(splitBalance(0)).toEqual({ amountPaisa: 0, side: '' })
    expect(formatBalance(1250000)).toBe('12,500.00 Dr')
    expect(formatBalance(-80000)).toBe('800.00 Cr')
    expect(formatBalance(0)).toBe('0.00')
  })
})
