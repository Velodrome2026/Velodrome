import { expect, test } from 'vitest'
import { formatDay, lastWeeks } from './dates'

test('the last weeks end today, on the local day', () => {
  // Just after midnight: in Israel the UTC day is still the day before.
  expect(lastWeeks(12, new Date(2026, 11, 9, 0, 30))).toEqual({ start: '2026-09-16', end: '2026-12-09' })
  expect(lastWeeks(1, new Date(2026, 0, 3, 23, 30))).toEqual({ start: '2025-12-27', end: '2026-01-03' })
})

test('days are shown day first', () => {
  expect(formatDay('2026-12-09')).toBe('09/12/2026')
})
