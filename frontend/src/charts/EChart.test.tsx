import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getInstanceByDom, type ECharts } from 'echarts/core'
import { createRef } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import { ADA, BEN, climb, result } from '../test/chartData'
import type { ChartData, ChartLine, Metric } from './chartData'
import { EChart, type EChartHandle } from './EChart'
import { zoomedHeading } from './export/exportChart'
import { toSvg } from './export/picture'
import { buildOption, zoomedOption } from './options'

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

// --- Zoomed in on one period

// ECharts leaves out lines without a colour.
beforeEach(() => {
  const { style } = document.documentElement
  style.setProperty('--rider-color-1', '#111111')
  style.setProperty('--rider-color-2', '#222222')
  return () => document.documentElement.removeAttribute('style')
})

const HOLES = DAYS.map((_, i) => (i === 4 ? null : 13 + i * 10))
const STEPS = climb(DAYS, result(1, 0, DAYS.map((_, i) => 15 + i * 10)), result(2, 0, HOLES))
const still = (data: ChartData, riders: ChartLine[] = [ADA, BEN], showAverage = false) => (
  <EChart
    option={{ ...buildOption(data, riders, { showAverage, groupBy: 'metrics' }), animation: false }}
    label="Climb"
    zoomKey="march"
  />
)

/** The values of the markers in the SVG, read from their places. */
const drawnValues = (grid = 0) =>
  [...document.querySelectorAll('svg path[transform^="matrix"]')]
    .map((path) => path.getAttribute('transform')!.match(/-?[\d.]+/g)!.slice(4).map(Number))
    .filter((place) => instance().containPixel({ gridIndex: grid }, place))
    .map((place) => Math.round((instance().convertFromPixel({ gridIndex: grid }, place) as number[])[1] * 10) / 10)
    .sort((a, b) => a - b)
/** The riders' lines. A line with one point has no segments, and the average lines are thinner. */
const drawnLines = () =>
  [...document.querySelectorAll('svg path[stroke-width="2"][fill="none"]')].filter((path) => /[CL]/.test(path.getAttribute('d')!)).length
const averageLines = () => document.querySelectorAll('svg path[stroke-width="1.5"]').length
const dateLabels = () => [...document.querySelectorAll('svg text')].map((t) => t.textContent).filter((t) => /^\d\d\/\d\d$/.test(t!))

/** Drags over all the values, from just before one place on the date axis to just after another. */
function dragPeriods(from: number, to: number) {
  const place = (i: number) => instance().convertToPixel({ xAxisIndex: 0 }, i)
  drag(instance(), [Math.max(place(from) - 9, place(0) + 1), 30], [Math.min(place(to) + 9, place(9) - 1), 170])
}

test.each([
  ['first', 0, [13, 15]],
  ['middle', 5, [63, 65]],
  ['last', 9, [103, 105]],
  ['one that a rider has no value in', 4, [55]],
])('a zoom onto one period draws only its points: the %s', async (_, period, expected) => {
  render(still(STEPS))
  const all = { values: drawnValues(), lines: drawnLines(), dates: dateLabels() }
  expect(all).toMatchObject({ lines: 2, values: { length: 19 } })
  dragPeriods(period, period)
  expect(drawnValues()).toEqual(expected)
  expect(drawnLines()).toBe(0)
  expect(dateLabels()).toEqual([`${DAYS[period].slice(8)}/03`])
  await userEvent.click(screen.getByRole('button', { name: 'Reset zoom' }))
  expect({ values: drawnValues(), lines: drawnLines(), dates: dateLabels() }).toEqual(all)
})

test('from several periods to one, and back to several: the lines and the points return', () => {
  render(still(STEPS))
  dragPeriods(2, 6)
  const several = drawnValues()
  expect(several).toEqual([33, 35, 43, 45, 55, 63, 65, 73, 75])
  expect(drawnLines()).toBe(2)
  dragPeriods(3, 3)
  expect(drawnValues()).toEqual([43, 45])
  act(() => {
    const dataZoomId = '\0_ec_\0toolbox-dataZoom_xAxis0'
    instance().dispatchAction({ type: 'dataZoom', batch: [{ dataZoomId, startValue: 2, endValue: 6 }] })
  })
  expect(drawnValues()).toEqual(several)
  expect(drawnLines()).toBe(2)
})

test('in a long line without markers, the one period gets them until the reset', async () => {
  const days = Array.from({ length: 40 }, (_, i) => new Date(Date.UTC(2026, 2, 1 + i)).toISOString().slice(0, 10))
  render(still(climb(days, result(1, 0, days.map((_, i) => 10 + i)))))
  expect(drawnValues()).toEqual([])
  const x = instance().convertToPixel({ xAxisIndex: 0 }, 20)
  drag(instance(), [x - 4, 30], [x + 4, 170])
  expect(drawnValues()).toEqual([30])
  await userEvent.click(screen.getByRole('button', { name: 'Reset zoom' }))
  expect(drawnValues()).toEqual([])
  expect(drawnLines()).toBe(1)
})

test('redraws and a new size keep the one period, and the average is still that of the whole chart', () => {
  const { rerender } = render(still(STEPS))
  dragPeriods(5, 5)
  rerender(still(STEPS, [ADA, BEN], true))
  expect(drawnValues()).toEqual([63, 65])
  expect(averageLines()).toBe(2)
  const [line] = document.querySelectorAll('svg path[stroke-width="1.5"]')
  const y = Number(/^M[\d.]+ ([\d.]+)/.exec(line.getAttribute('d')!)![1])
  expect(instance().convertFromPixel({ yAxisIndex: 0 }, y)).toBeCloseTo(60, -1) // of 15, 25 ... 105
  rerender(still(STEPS, [BEN], true))
  expect(drawnValues()).toEqual([63])
  act(() => {
    instance().resize({ width: 700, height: 260 })
    instance().getZr().flush()
  })
  expect(drawnValues()).toEqual([63])
  rerender(still(STEPS))
  expect(drawnValues()).toEqual([63, 65])
})

test('the tooltip on the one period has only its values', () => {
  render(still(STEPS))
  dragPeriods(4, 4)
  const tooltipAt = (x: number) => {
    act(() => instance().dispatchAction({ type: 'showTip', x, y: 100 }))
    return screen.getByRole('img', { name: 'Climb' }).textContent
  }
  for (const x of [60, 258, 450]) {
    const text = tooltipAt(x)
    expect(text).toContain('05/03/2026')
    expect(text).toContain('Ada55 m')
    expect(text).toContain('BenNo data')
  }
})

test('a reset from the keyboard hides the tooltip under a mouse that did not move', async () => {
  render(still(STEPS))
  dragPeriods(5, 5)
  act(() => instance().dispatchAction({ type: 'showTip', x: 258, y: 100 }))
  const hidden = vi.fn()
  instance().on('hideTip', hidden)
  screen.getByRole('button', { name: 'Reset zoom' }).focus()
  await userEvent.keyboard('{Enter}')
  await act(() => new Promise((resolve) => setTimeout(resolve, 50))) // ECharts would show it again after a moment
  expect(hidden).toHaveBeenCalled()
  expect(screen.getByRole('img', { name: 'Climb' }).textContent).not.toContain('01/03/2026')
})

test.each([
  ['week', ['2026-03-02', '2026-03-09', '2026-03-16'], '09/03'],
  ['month', ['2026-01-01', '2026-02-01', '2026-03-01'], '02/2026'],
  ['year', ['2024-01-01', '2025-01-01', '2026-01-01'], '2025'],
] as const)('one %s, with a shaded area: only its point and its label', (granularity, periods, label) => {
  const data = { ...climb([...periods], result(1, 0, [20, 30, 40], [15, 24, 35], [26, 37, 46])), granularity } as ChartData
  render(still(data, [ADA]))
  const x = instance().convertToPixel({ xAxisIndex: 0 }, 1)
  drag(instance(), [x - 40, 30], [x + 40, 170])
  expect(drawnValues()).toEqual([30])
  const words = [...document.querySelectorAll('svg text')].map((t) => t.textContent)
  expect(words.filter((word) => word!.includes('/') || /^20\d\d$/.test(word!))).toEqual([label])
})

test.each([['line', [16, 180]], ['dots', [252, 270]]])(
  'one period on a line with dots, dragged in the row of the %s: both rows show only that period',
  async (_, [top, bottom]) => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300)
    const weights = result(1, 1, DAYS.map((_, i) => 66 + i / 5))
    const data = { ...STEPS, summary: { periods: DAYS, results: [...STEPS.summary.results, weights] }, dots: { name: 'Weight', unit: 'kg' } }
    render(still(data as ChartData, [ADA]))
    const all = [drawnValues(0), drawnValues(1)]
    expect(all.map((values) => values.length)).toEqual([10, 10])
    const x = instance().convertToPixel({ xAxisIndex: 0 }, 5)
    drag(instance(), [x - 9, top], [x + 9, bottom])
    expect([drawnValues(0), drawnValues(1)]).toEqual([[65], [67]])
    await userEvent.click(screen.getByRole('button', { name: 'Reset zoom' }))
    expect([drawnValues(0), drawnValues(1)]).toEqual(all)
  },
)

test('one period on a line with an axis for each metric, and on compared ranges with a period more', () => {
  const metrics = [{ name: 'Climb', unit: 'm' }, { name: 'Weight', unit: 'kg' }]
  const lines = metrics.map(({ name }, i) => ({ ...ADA, riderId: i, name, color: i, shape: 0 }))
  const values = result(0, 0, DAYS.map((_, i) => 15 + i * 10))
  const own = { ...climb(DAYS, values, result(1, 0, DAYS.map((_, i) => 61 + i))), lineMetrics: metrics } as ChartData
  const { unmount } = render(still(own, lines))
  const x = instance().convertToPixel({ xAxisIndex: 0 }, 5)
  drag(instance(), [x - 9, 34], [x + 9, 160])
  expect(document.querySelectorAll('svg path[transform^="matrix"]')).toHaveLength(2)
  expect(drawnValues()[0]).toBe(65)
  unmount()

  const compared = {
    ...climb(DAYS.slice(0, 9), result(0, 0, HOLES.slice(0, 9)), { ...values, rider_id: 1 }),
    linePeriods: [DAYS.slice(0, 9), DAYS],
  }
  render(still(compared as ChartData, lines))
  dragPeriods(9, 9)
  expect(drawnValues()).toEqual([105])
})

test.each(['scatter', 'timeBars'] as const)('%s over time: one period shows only its values, and a reset shows all', async (kind) => {
  render(still({ ...STEPS, kind } as ChartData, [ADA]))
  const marks = () =>
    kind === 'scatter'
      ? drawnValues()
      : [...document.querySelectorAll('svg text')].map((t) => t.getAttribute('text-anchor') === 'middle' ? Number(t.textContent) : NaN).filter(Boolean).sort((a, b) => a - b)
  const all = marks()
  expect(all).toEqual(DAYS.map((_, i) => 15 + i * 10))
  const x = instance().convertToPixel({ xAxisIndex: 0 }, 5)
  drag(instance(), [x - 9, 30], [x + 9, 170])
  expect(marks()).toEqual([65])
  await userEvent.click(screen.getByRole('button', { name: 'Reset zoom' }))
  expect(marks()).toEqual(all)
})

test('on one period the value axis keeps the dragged range, and after a redraw it is that of the whole chart', () => {
  const { rerender } = render(still(STEPS))
  const all = numbers()
  const x = instance().convertToPixel({ xAxisIndex: 0 }, 5)
  const top = instance().convertFromPixel({ yAxisIndex: 0 }, 50)
  const bottom = instance().convertFromPixel({ yAxisIndex: 0 }, 150)
  drag(instance(), [x - 9, 50], [x + 9, 150])
  expect(instance().convertFromPixel({ yAxisIndex: 0 }, 24.5)).toBeCloseTo(top, -1)
  expect(instance().convertFromPixel({ yAxisIndex: 0 }, 178)).toBeCloseTo(bottom, -1)
  expect(numbers()).toEqual(['40', '60', '80', '100'])
  rerender(still(STEPS, [ADA, BEN], true))
  expect(numbers()).toEqual(all)
  expect(drawnValues()).toEqual([63, 65])
})

const HOLED = [15, null, 35, 45, null, null, 75, 85, 95, 105]
/** Everything that is drawn, in any order, except the text and the hidden icons of the drag tool. */
const shapes = () =>
  [...document.querySelectorAll('svg path:not([transform^="translate(-"])')]
    .map((path) => ['d', 'transform', 'fill', 'stroke', 'stroke-width', 'stroke-opacity'].map((name) => path.getAttribute(name)).join(' '))
    .sort()
const zoomToDay = (day: number) =>
  act(() => {
    const dataZoomId = '\0_ec_\0toolbox-dataZoom_xAxis0'
    instance().dispatchAction({ type: 'dataZoom', batch: [{ dataZoomId, startValue: day, endValue: day }] })
  })

test.each([
  ['a day at the start of a gap', 0, [15]],
  ['a missing day', 1, []],
  ['a day between two gaps', 2, [35]],
  ['a day at the end of a longer gap', 6, [75]],
  ['another missing day', 5, []],
  ['a day beside no gap', 8, [95]],
])('with lines across gaps, a zoom onto %s draws only its point', async (_, day, expected) => {
  const data = { ...climb(DAYS, result(1, 0, HOLED)), joinsShortGaps: true } as ChartData
  render(still(data, [ADA]))
  const all = shapes()
  expect(crossings()).toHaveLength(2)
  zoomToDay(day)
  expect(drawnValues()).toEqual(expected)
  expect([crossings().length, drawnLines()]).toEqual([0, 0])
  await userEvent.click(screen.getByRole('button', { name: 'Reset zoom' }))
  expect(shapes()).toEqual(all)
})

test.each([[2, 'Ada35 m'], [5, 'AdaNo data']])('with lines across gaps, the tooltip on only day %i says %s', (day, text) => {
  render(still({ ...climb(DAYS, result(1, 0, HOLED)), joinsShortGaps: true } as ChartData, [ADA]))
  zoomToDay(day)
  act(() => instance().dispatchAction({ type: 'showTip', x: 258, y: 100 }))
  expect(screen.getByRole('img', { name: 'Climb' }).textContent).toContain(text)
})

test('over 100 days, a day without a marker gets a small, filled one while it is the only day', async () => {
  const days = Array.from({ length: 120 }, (_, i) => new Date(Date.UTC(2026, 2, 1 + i)).toISOString().slice(0, 10))
  const values = days.map((_, i) => (i === 3 || i === 50 ? null : 10 + i))
  render(still({ ...climb(days, result(1, 0, values)), joinsShortGaps: true } as ChartData, [ADA]))
  const all = shapes()
  expect(drawnValues()).toEqual([])
  // The place of a point in the series of lines across gaps, and a day far after them.
  for (const day of [1, 4, 90]) {
    zoomToDay(day)
    expect(drawnValues()).toEqual([10 + day])
    expect(document.querySelector('svg path[transform^="matrix"]')!.getAttribute('fill')).toBe('#111111')
    expect(crossings()).toEqual([])
  }
  await userEvent.click(screen.getByRole('button', { name: 'Reset zoom' }))
  expect(shapes()).toEqual(all)
})

test('on one day the lines across gaps have no points left, and the day keeps its value', () => {
  const option = buildOption({ ...climb(DAYS, result(1, 0, HOLED)), joinsShortGaps: true } as ChartData, [ADA], { showAverage: false, groupBy: 'metrics' })
  const zoom = [{ dataZoomId: 'xAxis0', startValue: 2, endValue: 2 }]
  expect(zoomedOption(option, zoom).series).toEqual([{ data: [] }, { data: HOLED }])
  expect(zoomedOption(option, []).series).toEqual((option.series as { data: unknown }[]).map(({ data }) => ({ data })))
})

test('lines across gaps do not change the value axis', () => {
  const data = climb(DAYS, result(1, 0, HOLED))
  const { unmount } = render(still(data, [ADA]))
  const labels = numbers()
  unmount()
  render(still({ ...data, joinsShortGaps: true } as ChartData, [ADA]))
  expect(numbers()).toEqual(labels)
})

test('a row of dots without any value does not take over the range of the line', () => {
  const none = result(1, 1, DAYS.map(() => null))
  const data = { ...climb(DAYS, result(1, 0, DAYS.map((_, i) => 500 + i * 10)), none), dots: { name: 'Weight', unit: 'kg' } }
  draw(data as ChartData)
  expect(numbers()).toEqual(['500', '520', '540', '560', '580', '600'])
})

const zoomDates = (startValue: number, endValue: number) =>
  act(() => {
    const dataZoomId = '\0_ec_\0toolbox-dataZoom_xAxis0'
    instance().dispatchAction({ type: 'dataZoom', batch: [{ dataZoomId, startValue, endValue }] })
  })

test('on several periods the lines go on to the points outside the zoom', () => {
  render(still(STEPS, [ADA]))
  zoomDates(3, 6)
  const [line] = document.querySelectorAll('svg path[stroke-width="2"][fill="none"]')
  const places = line.getAttribute('d')!.match(/-?[\d.]+/g)!.map(Number).filter((_, i) => i % 2 === 0)
  const [first, last] = [3, 6].map((i) => instance().convertToPixel({ xAxisIndex: 0 }, i))
  expect(Math.min(...places)).toBeLessThan(first - 50)
  expect(Math.max(...places)).toBeGreaterThan(last + 50)
})

const WIDE = { ...result(1, 0, DAYS.map(() => 50)), low: DAYS.map((_, i) => (i === 2 ? 5 : 48)), high: DAYS.map((_, i) => (i === 7 ? 95 : 52)) }
const METRICS = [{ name: 'Climb', unit: 'm' }, { name: 'Weight', unit: 'kg' }]

test.each([
  ['a shaded area', climb(DAYS, WIDE), [ADA]],
  [
    'an axis for each metric',
    { ...climb(DAYS, result(0, 0, DAYS.map((_, i) => 15 + i * 10)), result(1, 0, DAYS.map((_, i) => 61 + i))), lineMetrics: METRICS },
    METRICS.map(({ name }, i) => ({ ...ADA, riderId: i, name, color: i })),
  ],
])('one period with %s: the value axes stay as they were', (_, data, riders) => {
  render(still(data as ChartData, riders))
  const all = numbers()
  zoomDates(5, 5)
  expect(dateLabels()).toEqual(['06/03'])
  expect(numbers()).toEqual(all)
})

/** The text that is drawn, with the box around each line of it. */
const drawnTexts = () =>
  instance().getZr().storage.getDisplayList(true).filter((el) => el.type === 'tspan').map((el) => {
    const box = el.getBoundingRect().clone()
    const transform = el.getComputedTransform()
    if (transform) box.applyTransform(transform)
    return { text: (el as unknown as { style: { text: string } }).style.text.trim(), box }
  })
/** Bars grouped by riders, in a card of this width. Every rider has these values. */
function drawByRider(metrics: Metric[], values: number[], count: number, width: number) {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width)
  const riders = Array.from({ length: count }, (_, i) => ({ ...ADA, riderId: i + 1, name: `Rider ${i + 1}` }))
  const results = riders.flatMap((r) => values.map((v, i) => result(r.riderId, i, [v])))
  const data: ChartData = { kind: 'bars', metrics, summary: { periods: ['2026-03-01'], results } }
  const option = { ...buildOption(data, riders, { showAverage: false, groupBy: 'riders' }), animation: false }
  render(<EChart option={option} label="Climb" zoomKey={null} />)
}

// The durations under the bars of Best Powers, in the narrowest card: three per row in a window of 1366 pixels.
const DURATIONS = ['5 s', '1 min', '5 min', '20 min']
test.each([1, 2, 3, 4, 5, 6, 7, 8])('grouped by %i riders, the durations do not overlap in a narrow card', (count) => {
  drawByRider(DURATIONS.map((name) => ({ name, unit: 'W/kg' })), [16, 8, 6, 5], count, 302)
  const texts = drawnTexts()
  const boxes = texts.filter(({ text }) => DURATIONS.includes(text)).map(({ box }) => box)
  const key = texts.filter(({ text }) => text === 'Left to right: 5 s · 1 min · 5 min · 20 min')
  // Every bar has its name, or one line names them all.
  expect([boxes.length, key.length]).toEqual(count <= 5 ? [count * 4, 0] : [0, 1])
  boxes.sort((a, b) => a.x - b.x)
  for (const [i, box] of boxes.slice(1).entries()) expect(box.x).toBeGreaterThanOrEqual(boxes[i].x + boxes[i].width)
})

// One, two and three charts per row in a window of 1366 pixels.
const WIDTHS = [1006, 478, 302]
test.each(WIDTHS.flatMap((width) => [1, 2, 3, 4, 5, 6, 7, 8].map((count) => [count, width])))(
  'grouped by %i riders, metrics with different units do not overlap in a card of %i pixels',
  (count, width) => {
    const metrics = [{ name: 'Distance', unit: 'km' }, { name: 'Climb', unit: 'm' }, { name: 'TSS', unit: 'TSS' }]
    drawByRider(metrics, [12345, 4210, 373.5], count, width)
    const texts = drawnTexts()
    const countOf = (...names: string[]) => texts.filter(({ text }) => names.includes(text)).length
    const isLabelled = count <= 6
    // A flat name takes two lines.
    expect(countOf('Distance [km]', 'Distance')).toBe(isLabelled ? count : 0)
    expect([countOf('Climb [m]'), countOf('TSS')]).toEqual(isLabelled ? [count, count] : [0, 0])
    expect(countOf('12,345', '4,210', '373.5')).toBe(isLabelled ? count * 3 : 0)
    expect(countOf('Left to right: Distance [km] · Climb [m] · TSS')).toBe(isLabelled ? 0 : 1)
    const overlaps = texts.flatMap((a, i) =>
      texts.slice(i + 1).filter((b) => {
        const across = Math.min(a.box.x + a.box.width, b.box.x + b.box.width) - Math.max(a.box.x, b.box.x)
        const down = Math.min(a.box.y + a.box.height, b.box.y + b.box.height) - Math.max(a.box.y, b.box.y)
        return across > 0.5 && down > 0.5
      }).map((b) => `${a.text} / ${b.text}`),
    )
    expect(overlaps).toEqual([])
  },
)
