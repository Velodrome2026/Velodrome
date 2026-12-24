import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { ChartArea } from './ChartArea'

test.each([
  { riderCount: 0, chartCount: 0, shows: 'Select a cyclist' },
  { riderCount: 0, chartCount: 2, shows: 'Select a cyclist' },
  { riderCount: 1, chartCount: 0, shows: 'Select a graph' },
  { riderCount: 1, chartCount: 2, shows: 'the charts' },
])('$riderCount riders and $chartCount charts: $shows', ({ riderCount, chartCount, shows }) => {
  render(
    <ChartArea riderCount={riderCount} chartCount={chartCount}>
      <p>the charts</p>
    </ChartArea>,
  )
  const all = ['Select a cyclist', 'Select a graph', 'the charts']
  expect(all.filter((text) => screen.queryByText(text))).toEqual([shows])
})
