import { renderHook } from '@testing-library/react'
import { expect, test } from 'vitest'
import { rider } from '../test/fakeApi'
import { RidersContext, useChartRiders, type Riders } from './riders'

const chartRiders = (riders: Riders['riders']) => {
  const selected = [{ riderId: 3, color: 0, shape: 0 }, { riderId: 1, color: 1, shape: 0 }]
  const value = { riders, selected } as Riders
  return renderHook(() => useChartRiders(), {
    wrapper: ({ children }) => <RidersContext value={value}>{children}</RidersContext>,
  }).result.current
}

test('charts get the selected riders with their short names, in the order they were selected', () => {
  const ada = { ...rider(1, 'Ada Long'), short_name: 'Ada.L' }
  expect(chartRiders([ada, rider(2, 'Ben'), rider(3, 'Cleo')])).toEqual([
    { riderId: 3, color: 0, shape: 0, name: 'Cleo' },
    { riderId: 1, color: 1, shape: 0, name: 'Ada.L' },
  ])
})

test('while the roster loads there are none', () => {
  expect(chartRiders(null)).toEqual([])
})
