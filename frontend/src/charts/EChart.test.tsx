import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getInstanceByDom, type ECharts } from 'echarts/core'
import { createRef } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import { ADA, BEN, climb, result } from '../test/chartData'
import type { ChartData, ChartLine } from './chartData'
import { EChart, type EChartHandle } from './EChart'
import { zoomedHeading } from './export/exportChart'
import { toSvg } from './export/picture'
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

// --- Lines across short gaps

const GAPPED = {
  ...climb(DAYS, result(1, 0, [10, null, 20, null, null, null, 30, 40, 50, 60]), result(1, 1, DAYS.map(() => 68))),
  dots: { name: 'Weight', unit: 'kg' },
  joinsShortGaps: true,
} as ChartData
/** The lines across gaps, as pairs of points. */
const crossings = () =>
  [...document.querySelectorAll('path[stroke-opacity="0.35"]')].flatMap((path) =>
    [...path.getAttribute('d')!.matchAll(/M([-\d.]+) ([-\d.]+)L([-\d.]+) ([-\d.]+)/g)].map((m) => m.slice(1).map(Number)),
  )
/** Where a day and its value are in the chart. */
const place = (day: number, value: number) =>
  instance().convertToPixel({ xAxisIndex: 0, yAxisIndex: 0 }, [day, value]) as number[]
const expectCrossings = () => {
  const expected = [[...place(0, 10), ...place(2, 20)], [...place(2, 20), ...place(6, 30)]]
  const drawn = crossings()
  expect(drawn).toHaveLength(2)
  drawn.flat().forEach((at, i) => expect(at).toBeCloseTo(expected.flat()[i], 0))
}

test('a zoom that starts or ends inside a gap still shows the line across it', () => {
  draw(GAPPED)
  expectCrossings()
  const zoomDays = (startValue: number, endValue: number) =>
    act(() => {
      const dataZoomId = '\0_ec_\0toolbox-dataZoom_xAxis0'
      instance().dispatchAction({ type: 'dataZoom', batch: [{ dataZoomId, startValue, endValue }] })
    })
  const before = crossings()
  for (const [start, end] of [[4, 8], [1, 4], [3, 5]]) {
    zoomDays(start, end)
    expect(crossings()).not.toEqual(before)
    expectCrossings()
  }
})

test('pointing at any day says the same with and without the lines across gaps', () => {
  const tooltips = (data: ChartData) => {
    const { unmount } = draw(data)
    const texts = DAYS.map((_, day) => {
      const [x] = place(day, 30)
      act(() => {
        instance().dispatchAction({ type: 'showTip', x, y: 40 })
      })
      return [...instance().getDom().children].at(-1)!.textContent
    })
    unmount()
    return texts
  }
  const shown = tooltips(GAPPED)
  expect(shown[0]).toBe('01/03/2026Ada10 m · 68 kg')
  expect(shown[4]).toBe('05/03/2026AdaNo data · 68 kg')
  expect(shown).toEqual(tooltips({ ...GAPPED, joinsShortGaps: false } as ChartData))
})

// --- The labels of the value axes

/** Without the dates and the names of the axes. */
const numbers = () =>
  [...document.querySelectorAll('svg text')].map((t) => t.textContent ?? '').filter((word) => /^-?[\d.,]+k?$/.test(word))
const draw = (data: ChartData, riders: ChartLine[] = [ADA]) =>
  render(
    <EChart option={buildOption(data, riders, { showAverage: false, groupBy: 'metrics' })} label="Climb" zoomKey="march" />,
  )
const zoomValues = (startValue: number, endValue: number, axis = 0) =>
  act(() => {
    const dataZoomId = `\0_ec_\0toolbox-dataZoom_yAxis${axis}`
    instance().dispatchAction({ type: 'dataZoom', batch: [{ dataZoomId, startValue, endValue }] })
  })

test.each([
  ['raw ends at the bottom and the top', [0, 150], 28.1234567, 133.7654321, ['30', '60', '90', '120']],
  ['small values', [10, 10.1], 10.013, 10.087, ['10.02', '10.04', '10.06', '10.08']],
  ['thousands', [1000, 4000], 1000.21, 1000.83, ['1,000.4', '1,000.6', '1,000.8']],
  ['around zero', [-5, 5], -1.234, 1.234, ['-1', '-0.5', '0', '0.5', '1']],
  ['a box from the end of the axis', [0, 150], 0, 97.531, ['0', '20', '40', '60', '80']],
  ['a box without height', [0, 150], 109.3, 109.3, ['60', '70', '80', '90', '100']],
])('zoomed labels are round and all different: %s', (_, ends, low, high, expected) => {
  draw(climb(DAYS, result(1, 0, DAYS.map((_, i) => ends[i % 2]))))
  zoomValues(low, high)
  expect(numbers()).toEqual(expected)
})

test('a reset, and a redraw with other riders, bring the usual labels back', async () => {
  const { rerender } = render(chartOf())
  const all = numbers()
  drag(instance(), [120, 40], [380, 140])
  expect(numbers()).toEqual(['400', '600', '800', '1,000'])
  await userEvent.click(screen.getByRole('button', { name: 'Reset zoom' }))
  expect(numbers()).toEqual(all)

  drag(instance(), [120, 40], [380, 140])
  rerender(chartOf([BEN]))
  expect(numbers()).toContain('0')
  // The labels don't make the next drag zoom twice.
  const zooms = vi.fn()
  instance().on('datazoom', zooms)
  drag(instance(), [120, 40], [380, 140])
  expect(zooms).toHaveBeenCalledOnce()
})

test('with an axis for each metric, only the zoomed axis changes and thousands stay short', () => {
  const metrics = [{ name: 'Climb', unit: 'm' }, { name: 'Weight', unit: 'kg' }]
  const climbed = result(0, 0, DAYS.map((_, i) => 12000 + i * 25))
  const data = { ...climb(DAYS, climbed, result(1, 0, DAYS.map((_, i) => 60 + i))), lineMetrics: metrics }
  draw(data as ChartData, metrics.map(({ name }, i) => ({ ...ADA, riderId: i, name, color: i, shape: i })))
  const before = numbers()
  zoomValues(12011.7, 12093.4)
  const weights = before.filter((label) => !label.endsWith('k'))
  expect(weights.length).toBeGreaterThan(2)
  expect(numbers()).toEqual(['12.02k', '12.04k', '12.06k', '12.08k', ...weights])
})

test('the row of dots has round labels of its own', () => {
  const weights = result(1, 1, DAYS.map((_, i) => 66 + i / 4))
  const data = { ...climb(DAYS, result(1, 0, DAYS.map((_, i) => i)), weights), dots: { name: 'Weight', unit: 'kg' } }
  draw(data as ChartData)
  const line = ['0', '2', '4', '6', '8', '10']
  expect(numbers()).toEqual([...line, '66', '67', '68', '69'])
  zoomValues(66.412, 67.913, 1)
  expect(numbers()).toEqual([...line, '67'])
})

const LINE_DRAG = [[120, 40], [380, 143]] as const
const DOTS_DRAG = [[150, 250], [420, 271]] as const

test.each([
  ['the line, then the dots', LINE_DRAG, DOTS_DRAG],
  ['the dots, then the line', DOTS_DRAG, LINE_DRAG],
])('a drag in each row, %s: both stay zoomed, the last dates count, and the picture is the same', async (_, first, second) => {
  // High enough that labels at the raw ends would not be hidden by their neighbours.
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300)
  const weights = result(1, 1, DAYS.map((_, i) => 66 + i / 4))
  const data = { ...climb(DAYS, result(1, 0, DAYS.map((_, i) => i)), weights), dots: { name: 'Weight', unit: 'kg' } } as ChartData
  const ref = createRef<EChartHandle>()
  const chart = (showAverage: boolean) => (
    <EChart ref={ref} option={buildOption(data, [ADA], { showAverage, groupBy: 'metrics' })} label="Climb" zoomKey="march" />
  )
  const { rerender } = render(chart(false))
  const texts = (root: ParentNode, form: RegExp) =>
    [...root.querySelectorAll('text')].map((t) => t.textContent ?? '').filter((word) => form.test(word))
  const datesOf = (root: ParentNode) => texts(root, /^\d\d\/\d\d$/)
  const expectSamePicture = () => {
    const shown = {
      heading: { title: 'Climb', subtitle: '', dates: { start: DAYS[0], end: DAYS[9] } },
      data, riders: [ADA], settings: { showAverage: false, groupBy: 'metrics' as const }, zoom: ref.current!.zoom(),
    }
    const picture = new DOMParser().parseFromString(toSvg(shown).svg, 'image/svg+xml')
    expect(texts(picture, /^[\d.,]+$/)).toEqual(numbers())
    expect(datesOf(picture)).toEqual(datesOf(document))
    const { start, end } = zoomedHeading(shown).dates
    const days = datesOf(document)
    expect([start, end]).toEqual([days[0], days.at(-1)!].map((day) => `2026-03-${day.slice(0, 2)}`))
  }
  const all = { numbers: numbers(), dates: datesOf(document) }

  drag(instance(), [...first[0]], [...first[1]])
  const datesOfFirst = datesOf(document)
  drag(instance(), [...second[0]], [...second[1]])
  const zoomed = datesOf(document)
  expect(zoomed).not.toEqual(datesOfFirst)
  expect(numbers()).toEqual(['4', '5', '6', '7', '8', '67', '68', '69'])
  expectSamePicture()

  // Drawn again: the same dates, with all the values.
  rerender(chart(true))
  expect(datesOf(document)).toEqual(zoomed)
  expect(numbers()).toEqual(all.numbers)
  expectSamePicture()

  drag(instance(), [...first[0]], [...first[1]])
  drag(instance(), [...second[0]], [...second[1]])
  await userEvent.click(screen.getByRole('button', { name: 'Reset zoom' }))
  expect({ numbers: numbers(), dates: datesOf(document) }).toEqual(all)
  expect(screen.queryByRole('button', { name: 'Reset zoom' })).not.toBeInTheDocument()
})
