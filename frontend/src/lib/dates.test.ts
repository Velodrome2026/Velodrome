import { expect, test } from 'vitest'
import {
  axisLabel,
  earlierRange,
  formatDay,
  formatDayTime,
  isDateChoice,
  lastWeeks,
  moveToSeason,
  parseDay,
  periodName,
  rangeOf,
  tomorrow,
} from './dates'

test('the last weeks end today, on the local day', () => {
  // Just after midnight: in Israel the UTC day is still the day before.
  expect(lastWeeks(12, new Date(2026, 11, 9, 0, 30))).toEqual({ start: '2026-09-16', end: '2026-12-09' })
  expect(lastWeeks(1, new Date(2026, 0, 3, 23, 30))).toEqual({ start: '2025-12-27', end: '2026-01-03' })
})

test('tomorrow can be in the next year', () => {
  expect(tomorrow(new Date(2026, 11, 31, 23, 30))).toBe('2027-01-01')
})

test.each([
  ['a past season: its last day', 2024, { start: '2024-10-08', end: '2024-12-31' }],
  ['this season: today', 2026, { start: '2026-10-01', end: '2026-12-24' }],
  ['a season that has not begun: today', 2027, { start: '2026-10-01', end: '2026-12-24' }],
  ['no season yet: today', undefined, { start: '2026-10-01', end: '2026-12-24' }],
])('weeks back end on the right day for %s', (_, season, range) => {
  expect(rangeOf({ weeks: 12 }, season, new Date(2026, 11, 24, 0, 30))).toEqual(range)
})

test('chosen days stay the same in every season', () => {
  const days = { start: '2023-03-01', end: '2023-03-31' }
  expect(rangeOf(days, 2024)).toBe(days)
})

test.each([
  ['the same days', '2026-03-01', '2026-05-31', 2024, '2024-03-01', '2024-05-31'],
  ['a range already in that year', '2024-03-01', '2024-05-31', 2024, '2024-03-01', '2024-05-31'],
  ['across New Year', '2023-12-25', '2024-01-07', 2022, '2021-12-25', '2022-01-07'],
  ['29 February to a year without it', '2024-02-29', '2024-02-29', 2023, '2023-02-28', '2023-02-28'],
  ['an end that is still to come: today', '2024-10-01', '2024-12-31', 2026, '2026-10-01', '2026-12-24'],
  ['only days still to come: the last weeks', '2024-12-26', '2024-12-31', 2026, '2026-10-01', '2026-12-24'],
  ['before the first season', '2024-12-01', '2025-01-31', 2015, '2015-01-01', '2015-01-31'],
])('a range moves to another season: %s', (_, start, end, season, newStart, newEnd) => {
  expect(moveToSeason({ start, end }, season, new Date(2026, 11, 24))).toEqual({ start: newStart, end: newEnd })
})

test('days are shown day first', () => {
  expect(formatDay('2026-12-09')).toBe('09/12/2026')
})

test('a time is shown as it was recorded, without seconds', () => {
  expect(formatDayTime('2026-12-09T08:51:30')).toBe('09/12/2026 08:51')
  expect(formatDayTime('2026-12-09T23:05:59.123000')).toBe('09/12/2026 23:05')
})

test.each([
  ['9/12/2026', '2026-12-09'],
  [' 29/02/2024 ', '2024-02-29'],
  ['29/02/2023', null],
  ['12/13/2026', null],
  ['09/12/26', null],
  ['', null],
])('"%s" is read as %s', (text, day) => {
  expect(parseDay(text)).toBe(day)
})

test('only a sensible stored choice is used', () => {
  for (const good of [{ weeks: 1 }, { weeks: 12 }, { start: '2024-03-01', end: '2024-03-01' }]) {
    expect(isDateChoice(good)).toBe(true)
  }
  for (const bad of [null, 3, {}, { weeks: 0 }, { weeks: 13 }, { weeks: '4' }, { start: '2024-03-01' }]) {
    expect(isDateChoice(bad)).toBe(false)
  }
  expect(isDateChoice({ start: '2024-03-02', end: '2024-03-01' })).toBe(false)
  expect(isDateChoice({ start: '2024-02-31', end: '2024-03-01' })).toBe(false)
})

test('labels under a chart have the year only when the periods cross New Year', () => {
  const crossing = ['2025-12-29', '2026-01-05']
  expect(crossing.map((day) => axisLabel(day, 'week', crossing))).toEqual(['29/12\n2025', '05/01\n2026'])
  // The last week begins in the old year and ends in the new one.
  expect(axisLabel('2025-12-22', 'week', ['2025-12-22', '2025-12-29'])).toBe('22/12\n2025')
  expect(axisLabel('2026-03-02', 'day', ['2026-03-02', '2026-03-03'])).toBe('02/03')
  expect(axisLabel('2026-03-01', 'month', ['2026-03-01'])).toBe('03/2026')
  expect(axisLabel('2026-01-01', 'year', ['2026-01-01'])).toBe('2026')
})

test('a period in full always has its year', () => {
  expect(periodName('2026-11-09', 'day')).toBe('09/11/2026')
  expect(periodName('2026-11-09', 'week')).toBe('09/11/2026 · week')
  expect(periodName('2026-11-01', 'month')).toBe('11/2026')
})

test.each([
  ['1 year: the same dates', '2024-03-01', '2024-05-31', 1, 'year', '2023-03-01', '2023-05-31'],
  ['1 year from 29 February', '2024-02-29', '2024-02-29', 1, 'year', '2023-02-28', '2023-02-28'],
  ['1 month from a longer one', '2024-03-31', '2024-05-31', 1, 'month', '2024-02-29', '2024-04-30'],
  ['2 months across New Year', '2024-01-15', '2024-02-15', 2, 'month', '2023-11-15', '2023-12-15'],
  ['2 weeks across New Year', '2024-01-01', '2024-01-07', 2, 'week', '2023-12-18', '2023-12-24'],
  ['10 days', '2024-03-05', '2024-03-08', 10, 'day', '2024-02-24', '2024-02-27'],
] as const)('an earlier range, %s', (_, start, end, amount, unit, newStart, newEnd) => {
  expect(earlierRange({ start, end }, amount, unit)).toEqual({ start: newStart, end: newEnd })
})
