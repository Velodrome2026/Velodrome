import { describe, expect, it } from 'vitest'
import { apiWindow, monthOf, monthWindow, periodLabel, readWindow, seasonWindow, windowParams } from './period'

const read = (query: string, season = 2023) => readWindow(new URLSearchParams(query), season)

describe('Compare period', () => {
  it('reads the season, a month or chosen dates from the address', () => {
    expect(read('')).toEqual({ mode: 'season', from: '2023-01-01', to: '2023-12-31' })
    expect(read('period=month&month=3')).toEqual({ mode: 'month', from: '2023-03-01', to: '2023-03-31' })
    expect(read('period=month&month=2', 2024)).toEqual({ mode: 'month', from: '2024-02-01', to: '2024-02-29' }) // leap year
    expect(read('period=dates&from=2023-02-03&to=2023-02-17')).toEqual({ mode: 'dates', from: '2023-02-03', to: '2023-02-17' })
  })

  it('falls back to the season for anything it cannot use', () => {
    const season = seasonWindow(2023)
    expect(read('period=month&month=13')).toEqual(season)
    expect(read('period=dates&from=2023-03-10&to=2023-03-01')).toEqual(season) // backwards
    expect(read('period=dates&from=2022-12-20&to=2023-01-05')).toEqual(season) // outside the season
    expect(read('period=dates&from=2023-02-30&to=2023-03-01')).toEqual(season) // not a day
    expect(read('period=dates&from=2023-03-01')).toEqual(season)
  })

  it('writes the window back to the address, with nothing for the season', () => {
    expect(windowParams(seasonWindow(2023))).toEqual({ period: null, month: null, from: null, to: null })
    expect(windowParams(monthWindow(2023, 3))).toEqual({ period: 'month', month: '3', from: null, to: null })
    const dates = { mode: 'dates' as const, from: '2023-02-03', to: '2023-02-17' }
    expect(windowParams(dates)).toEqual({ period: 'dates', month: null, from: '2023-02-03', to: '2023-02-17' })
    const back = Object.entries(windowParams(dates)).filter((e): e is [string, string] => e[1] !== null)
    expect(readWindow(new URLSearchParams(back), 2023)).toEqual(dates) // round trip
  })

  it('asks the API for a window only when it is not the whole season', () => {
    expect(apiWindow(seasonWindow(2023))).toBeNull()
    expect(apiWindow(monthWindow(2023, 3))).toEqual({ from: '2023-03-01', to: '2023-03-31' })
    // Dates over the whole season are the season's request: switching to Dates doesn't load it again.
    expect(apiWindow({ mode: 'dates', from: '2023-01-01', to: '2023-12-31' })).toBeNull()
    expect(apiWindow({ mode: 'dates', from: '2023-01-01', to: '2023-12-30' })).toEqual({ from: '2023-01-01', to: '2023-12-30' })
  })

  it('reads the month a window starts in', () => {
    expect(monthOf(monthWindow(2023, 11))).toBe(11)
    expect(monthOf({ mode: 'dates', from: '2023-02-03', to: '2023-05-01' })).toBe(2)
  })

  it('names a span as the page writes it', () => {
    expect(periodLabel('2023-01-01', '2023-12-31')).toBe('2023')
    expect(periodLabel('2023-03-01', '2023-03-31')).toBe('March 2023')
    expect(periodLabel('2023-02-03', '2023-02-17')).toBe('3–17 Feb 2023')
    expect(periodLabel('2023-03-01', '2023-03-30')).toBe('1–30 Mar 2023') // not the whole month
  })
})
