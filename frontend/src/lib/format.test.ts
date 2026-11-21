import { describe, expect, it } from 'vitest'
import { formatDate, formatDateRange, formatDuration, formatNumber, formatOrdinal, formatSigned } from './format'

describe('format', () => {
  it('numbers: separators, decimals, real minus, no "−0"', () => {
    expect(formatNumber(123824)).toBe('123,824')
    expect(formatNumber(4.25, 1)).toBe('4.3')
    expect(formatNumber(-12)).toBe('−12')
    expect(formatNumber(-0.2)).toBe('0')
    expect(formatNumber(null)).toBe('–')
    expect(formatNumber(Number.NaN)).toBe('–')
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

  it('places', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(formatOrdinal)).toEqual(
      ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th'],
    )
    expect(formatOrdinal(null)).toBe('–')
  })

  it('date ranges, both days included', () => {
    expect(formatDateRange('2023-02-03', '2023-02-03')).toBe('3 Feb 2023')
    expect(formatDateRange('2023-02-03', '2023-02-17')).toBe('3–17 Feb 2023')
    expect(formatDateRange('2023-02-28', '2023-03-03')).toBe('28 Feb – 3 Mar 2023')
    expect(formatDateRange('2022-12-20', '2023-01-05')).toBe('20 Dec 2022 – 5 Jan 2023')
  })

  it('dates', () => {
    expect(formatDate('2024-06-30')).toBe('30 Jun 2024') // a bare day is a local day (no shift west of UTC)
    expect(formatDate(null)).toBe('–')
  })
})
