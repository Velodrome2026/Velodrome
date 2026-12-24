import { expect, test } from 'vitest'
import { formatDay, isDateChoice, lastWeeks, parseDay } from './dates'

test('the last weeks end today, on the local day', () => {
  // Just after midnight: in Israel the UTC day is still the day before.
  expect(lastWeeks(12, new Date(2026, 11, 9, 0, 30))).toEqual({ start: '2026-09-16', end: '2026-12-09' })
  expect(lastWeeks(1, new Date(2026, 0, 3, 23, 30))).toEqual({ start: '2025-12-27', end: '2026-01-03' })
})

test('days are shown day first', () => {
  expect(formatDay('2026-12-09')).toBe('09/12/2026')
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
