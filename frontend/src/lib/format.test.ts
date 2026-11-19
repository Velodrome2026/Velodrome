import { describe, expect, it } from 'vitest'
import { formatDate, formatDuration, formatNumber, formatPercent, formatSigned } from './format'

describe('format', () => {
  it('numbers: separators, decimals, real minus, no "−0"', () => {
    expect(formatNumber(123824)).toBe('123,824')
    expect(formatNumber(4.25, 1)).toBe('4.3')
    expect(formatNumber(-12)).toBe('−12')
    expect(formatNumber(-0.2)).toBe('0')
    expect(formatNumber(null)).toBe('–')
    expect(formatNumber(Number.NaN)).toBe('–')
  })

  it('shares as percentages', () => {
    expect(formatPercent(0.836)).toBe('84%')
    expect(formatPercent(0.836, 1)).toBe('83.6%')
    expect(formatPercent(0)).toBe('0%')
    expect(formatPercent(null)).toBe('–')
  })

  it('signed changes', () => {
    expect(formatSigned(4)).toBe('+4')
    expect(formatSigned(-11)).toBe('−11')
    expect(formatSigned(0)).toBe('0')
    expect(formatSigned(0.04, 1)).toBe('0.0')
  })

  it('durations from hours', () => {
    expect(formatDuration(4.42)).toBe('4:25:12')
    expect(formatDuration(0.41)).toBe('0:24:36')
    expect(formatDuration(null)).toBe('–')
  })

  it('dates', () => {
    expect(formatDate('2024-06-30')).toBe('30 Jun 2024')
    // A date-only string is that calendar day in any time zone (not UTC midnight).
    expect(formatDate('2024-01-15')).toBe(new Date(2024, 0, 15).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }))
    expect(formatDate(null)).toBe('–')
  })
})
