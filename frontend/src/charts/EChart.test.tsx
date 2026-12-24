import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getInstanceByDom, type ECharts } from 'echarts/core'
import { beforeEach, expect, test, vi } from 'vitest'
import { ADA, BEN, climb, result } from '../test/chartData'
import type { ChartData } from './chartData'
import { EChart } from './EChart'
import { buildOption } from './options'

// The real ECharts, because the zoom depends on how it behaves. jsdom has no layout, so the size is made up.
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(500)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null) // text is measured without it
  return () => vi.restoreAllMocks()
})

const DAYS = Array.from({ length: 10 }, (_, i) => `2026-03-${String(i + 1).padStart(2, '0')}`)
const DATA = climb(
  DAYS,
  result(1, 0, DAYS.map((_, i) => i * 100)),
  result(2, 0, DAYS.map((_, i) => i * 50)),
)
const chartOf = (riders = [ADA, BEN]) => (
  <EChart option={buildOption(DATA, riders, { showAverage: false, groupBy: 'metrics' })} label="Climb" zoomKey="march" />
)
const instance = () => getInstanceByDom(screen.getByRole('img', { name: 'Climb' }))!

function drag(chart: ECharts, from: [number, number], to: [number, number]) {
  const send = (type: 'mousedown' | 'mousemove' | 'mouseup', [x, y]: [number, number]) =>
    chart.getZr().handler.dispatch(type, { zrX: x, zrY: y, offsetX: x, offsetY: y, which: 1, preventDefault() {}, stopPropagation() {} } as never)
  act(() => {
    send('mousemove', from)
    send('mousedown', from)
    send('mousemove', [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2])
    send('mousemove', to)
    send('mouseup', to)
  })
}

type Batch = { batch: { dataZoomId: string; startValue: number; endValue: number }[] }

function dragAfterRedraws(count: number) {
  const { rerender, unmount } = render(chartOf())
  for (let i = 0; i < count; i++) rerender(chartOf())
  const events: Batch[] = []
  instance().on('datazoom', (event) => void events.push(event as Batch))
  drag(instance(), [120, 40], [380, 140])
  unmount()
  return events.map(({ batch }) => batch.map(({ dataZoomId, startValue, endValue }) => ({ dataZoomId, startValue, endValue })))
}

test('a drag zooms once, on the same range, however often the chart was redrawn', () => {
  const [first, ...more] = dragAfterRedraws(0)
  expect(more).toEqual([])
  expect(first).toHaveLength(2)
  expect(dragAfterRedraws(3)).toEqual([first])
})

test('hiding a rider keeps the zoomed dates and fits the values again; a reset shows everything', async () => {
  const { rerender } = render(chartOf())
  drag(instance(), [120, 40], [380, 140])
  const events: Batch[] = []
  instance().on('datazoom', (event) => void events.push(event as Batch))
  rerender(chartOf([BEN]))
  expect(events.map((e) => e.batch.map((z) => z.dataZoomId.includes('xAxis')))).toEqual([[true]])
  const reset = screen.getByRole('button', { name: 'Reset zoom' })
  await userEvent.click(reset)
  expect(reset).not.toBeInTheDocument()
  expect(document.activeElement).not.toBe(document.body)
})

test('a drag on a line with dots zooms both rows to the same dates, and a reset shows both again', async () => {
  const weights = result(1, 1, DAYS.map(() => 68))
  const data = { ...climb(DAYS, result(1, 0, DAYS.map((_, i) => i)), weights), dots: { name: 'Weight', unit: 'kg' } }
  const option = buildOption(data as ChartData, [ADA], { showAverage: false, groupBy: 'metrics' })
  render(<EChart option={option} label="Climb" zoomKey="march" />)
  const shown = () =>
    [0, 1].map((xAxisIndex) => [100, 400].map((x) => instance().convertFromPixel({ xAxisIndex }, x)))
  const [all] = shown()
  drag(instance(), [120, 30], [380, 90])
  const [line, dots] = shown()
  expect(line).not.toEqual(all)
  expect(dots).toEqual(line)
  await userEvent.click(screen.getByRole('button', { name: 'Reset zoom' }))
  expect(shown()).toEqual([all, all])
})
