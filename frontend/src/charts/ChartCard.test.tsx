import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { ADA, BEN, climb, result } from '../test/chartData'

// jsdom can't lay out a drawing, so ECharts is replaced and only what it is told is checked.
const chart = {
  setOption: vi.fn(),
  resize: vi.fn(),
  dispose: vi.fn(),
  dispatchAction: vi.fn(),
  on: vi.fn(),
}
vi.mock('echarts/core', () => ({ init: () => chart, use: vi.fn() }))

const { ChartCard } = await import('./ChartCard')

const DATA = climb(['2026-03-01', '2026-03-02'], result(1, 0, [100, 300]), result(2, 0, [50, null]))
const MARCH = { start: '2026-03-01', end: '2026-03-02' }
const CARD = { title: 'Climb Trend', subtitle: 'Daily climb - m', dates: MARCH, kind: 'line' as const, riders: [ADA, BEN] }

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
})

const drawn = () => (chart.setOption.mock.lastCall![0].series as { name: string }[]).map((s) => s.name)

test('shows its title and names the chart for screen readers', () => {
  render(<ChartCard {...CARD} data={DATA} />)
  expect(screen.getByRole('region', { name: 'Climb Trend' })).toBeInTheDocument()
  expect(screen.getByRole('img', { name: 'Climb Trend. Line chart of Ada, Ben.' })).toBeInTheDocument()
  expect(drawn()).toEqual(['Ada', 'Ben'])
})

test('a click on a name in the legend hides the rider, and another shows them', async () => {
  render(<ChartCard {...CARD} data={DATA} />)
  const ada = screen.getByRole('button', { name: 'Ada' })
  await userEvent.click(ada)
  expect(ada).toHaveAttribute('aria-pressed', 'false')
  expect(drawn()).toEqual(['Ben'])
  await userEvent.click(ada)
  expect(drawn()).toEqual(['Ada', 'Ben'])
})

test('the average line is off at first, and its value counts only days with data', async () => {
  render(<ChartCard {...CARD} data={DATA} />)
  expect(screen.queryByText(/avg/)).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Settings' }))
  await userEvent.click(screen.getByRole('switch', { name: 'Average line per rider' }))
  expect(screen.getByRole('button', { name: /Ada/ })).toHaveTextContent('avg 200 m')
  expect(screen.getByRole('button', { name: /Ben/ })).toHaveTextContent('avg 50 m')
})

test('loading, error and empty', async () => {
  const retry = vi.fn()
  const { rerender } = render(<ChartCard {...CARD} data={null} />)
  expect(screen.getByRole('status')).toHaveTextContent('Loading data...')
  rerender(<ChartCard {...CARD} data={null} error="The database is not available." onRetry={retry} />)
  expect(screen.getByRole('alert')).toHaveTextContent('The database is not available.')
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(retry).toHaveBeenCalledOnce()
  rerender(<ChartCard {...CARD} data={climb(['2026-03-01'], result(1, 0, [null]))} />)
  expect(screen.getByText('No data')).toBeInTheDocument()
  expect(screen.queryByRole('img')).toBeNull()
})

test('a rider who was just selected is loading, not without data', () => {
  const data = climb(['2026-03-01'], result(1, 0, [100]))
  const { rerender } = render(<ChartCard {...CARD} data={data} />)
  expect(screen.getByRole('button', { name: /Ben/ })).toHaveTextContent('Loading')
  expect(drawn()).toEqual(['Ada'])
  rerender(<ChartCard {...CARD} riders={[BEN]} data={data} />)
  expect(screen.getByRole('status')).toHaveTextContent('Loading data...')
})

test('a hidden rider who leaves the selection and comes back is shown', async () => {
  const { rerender } = render(<ChartCard {...CARD} data={DATA} />)
  await userEvent.click(screen.getByRole('button', { name: 'Ada' }))
  rerender(<ChartCard {...CARD} riders={[BEN]} data={DATA} />)
  rerender(<ChartCard {...CARD} data={DATA} />)
  expect(drawn()).toEqual(['Ada', 'Ben'])
})

test('full screen opens and closes, also when the browser closes it', async () => {
  let current: Element | null = null
  const change = (element: Element | null) => {
    current = element
    document.dispatchEvent(new Event('fullscreenchange'))
    return Promise.resolve()
  }
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => current })
  document.exitFullscreen = vi.fn(() => change(null))
  HTMLElement.prototype.requestFullscreen = function () {
    return change(this)
  }
  render(<ChartCard {...CARD} data={DATA} />)
  await userEvent.click(screen.getByRole('button', { name: 'Full screen' }))
  expect(current).toBe(screen.getByRole('region', { name: 'Climb Trend' }))
  await userEvent.click(screen.getByRole('button', { name: 'Exit full screen' }))
  expect(document.exitFullscreen).toHaveBeenCalledOnce()
  await userEvent.click(screen.getByRole('button', { name: 'Full screen' }))
  act(() => void change(null)) // Escape
  expect(screen.getByRole('button', { name: 'Full screen' })).toBeInTheDocument()
})

test("the caller's settings are offered, and the average only on charts over time", async () => {
  const onChange = vi.fn()
  const choices = [{ value: 'W', label: 'W' }, { value: 'W/kg', label: 'W/kg' }]
  render(<ChartCard {...CARD} kind="radar" data={null} settings={[{ label: 'Power', value: 'W', choices, onChange }]} />)
  await userEvent.click(screen.getByRole('button', { name: 'Settings' }))
  expect(screen.queryByRole('switch')).toBeNull()
  await userEvent.selectOptions(screen.getByLabelText('Power'), 'W/kg')
  expect(onChange).toHaveBeenCalledWith('W/kg')
})

const openMenu = () => userEvent.click(screen.getByRole('button', { name: 'Table, print and download' }))

test('the data table shows the riders in the chart, a dash for a missing value, and closes', async () => {
  render(<ChartCard {...CARD} data={DATA} />)
  await userEvent.click(screen.getByRole('button', { name: 'Ada' }))
  await openMenu()
  await userEvent.click(screen.getByRole('button', { name: 'View data table' }))
  const table = screen.getByRole('table')
  expect([...table.querySelectorAll('tr')].map((row) => [...row.children].map((c) => c.textContent))).toEqual([
    ['Day', 'Ben [m]'],
    ['01/03/2026', '50'],
    ['02/03/2026', '–'],
  ])
  await userEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('table')).toBeNull()
})

test('there is nothing to export while loading, after an error, without data, or with every rider hidden', async () => {
  const menu = () => screen.queryByRole('button', { name: 'Table, print and download' })
  const { rerender } = render(<ChartCard {...CARD} data={null} />)
  expect(menu()).toBeNull()
  rerender(<ChartCard {...CARD} data={DATA} error="The database is not available." />)
  expect(menu()).toBeNull()
  rerender(<ChartCard {...CARD} data={climb(['2026-03-01'], result(1, 0, [null]))} />)
  expect(menu()).toBeNull()
  rerender(<ChartCard {...CARD} data={DATA} />)
  expect(menu()).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Ada' }))
  await userEvent.click(screen.getByRole('button', { name: 'Ben' }))
  expect(menu()).toBeNull()
})

test('a download that fails says so', async () => {
  render(<ChartCard {...CARD} data={DATA} />) // the replaced ECharts can't make a picture
  await openMenu()
  await userEvent.click(screen.getByRole('button', { name: 'Download PNG' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('The download failed. Please try again.')
})
