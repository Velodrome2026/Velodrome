import type { EChartsCoreOption } from 'echarts/core'
import { axisLabel } from '../lib/dates'
import type { ChartRider } from '../riders/riders'
import { RIDER_COLORS } from '../riders/state'
import { average, dotSeries, formatValue, isTimeData, placesOf, timeSeries, totals, withUnit, type ChartData, type ChartLine, type Level, type Metric, type TimeData, type TotalsData } from './chartData'
import { buildTooltip, renderTooltip } from './tooltip'
import type { ZoomRange } from './EChart'

/** Which bars stand together: those of one metric, or those of one rider. */
export type GroupBy = 'metrics' | 'riders'
export type ChartSettings = { showAverage: boolean; groupBy: GroupBy }

/** With more periods than this, a marker on every point would hide the line. */
const MAX_MARKED_PERIODS = 31
/** With `joinsShortGaps`: up to this many missing days in a row are crossed by a thin line. More stay a gap. */
const MAX_JOINED_DAYS = 7
/** With `joinsShortGaps`: every day has a marker up to this many days. Each is an element, and thousands are slow. */
const MAX_MARKED_DAYS = 100
/** With more bars than this, the text on and under them would overlap. The tooltip still has every number. */
const MAX_LABELLED_BARS = 18
/**
 * With more bars than this, a user's own names and values stand upright: a card can be a third of the page.
 * Grouped by riders, the names of the ready-made charts do too, and their values when the units differ.
 */
const MAX_FLAT_LABELS = 4
const MAX_FLAT_VALUES = 6
/** With more bars than this, there is one line for each upright name, so the unit is written after the value. */
const MAX_WRAPPED_BARS = 12
/** Grouped by riders, with more bars than this, a ready-made chart's upright names would touch. One line names them all. */
const MAX_UPRIGHT_NAMES = 20

/** The row of dots under a line, in pixels. */
const DOTS_HEIGHT = 36

/** The width of an axis, in pixels, when each metric has one. */
const AXIS_WIDTH = 46
/** The marks of the legend, on top of each metric's axis. By `shape`. */
const AXIS_MARKS = ['●', '■', '▲', '◆']

// By the rider's `shape` number. Riders who share a colour differ in marker, dashes and the bar's pattern.
const MARKERS = ['circle', 'rect', 'triangle', 'diamond']
const HOLLOW_MARKERS = ['emptyCircle', 'emptyRect', 'emptyTriangle', 'emptyDiamond']
const DASHES = ['solid', 'dashed', 'dotted', [8, 3, 2, 3]]

/** The option for ECharts. `riders` are the ones to draw: hidden riders are left out. */
export function buildOption(data: ChartData, riders: ChartLine[], settings: ChartSettings): EChartsCoreOption {
  const theme = readTheme()
  const option = isTimeData(data)
    ? timeOption(data, riders, settings.showAverage, theme)
    : data.kind === 'bars'
      ? barsOption(data, riders, settings.groupBy, theme)
      : radarOption(data, riders, theme)
  return {
    aria: { enabled: false }, // the card names the chart for screen readers
    animation: !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
    animationDuration: 300,
    textStyle: { fontFamily: theme.font },
    tooltip: {
      trigger: 'axis',
      confine: true,
      backgroundColor: theme.ink,
      borderWidth: 0,
      padding: [8, 12],
      axisPointer: {
        type: data.kind === 'bars' || data.kind === 'timeBars' ? 'shadow' : 'line',
        lineStyle: { color: theme.muted, type: 'dashed' },
        shadowStyle: { color: theme.grid, opacity: 0.4 },
      },
      formatter: (points: { dataIndex: number }[]) =>
        renderTooltip(buildTooltip(data, riders, points[0].dataIndex, settings.groupBy)),
    },
    ...option,
  }
}

// --- Line, scatter and bars over time

function timeOption(data: TimeData, riders: ChartLine[], showAverage: boolean, theme: Theme): EChartsCoreOption {
  const { periods } = data.summary
  const isBelowZero = data.kind === 'timeBars' && riders.some((r) => timeSeries(data, r.riderId).values.some(isNegative))
  const xAxis = {
    ...(isBelowZero ? lowAxis(theme) : categoryAxis(theme)),
    boundaryGap: data.kind !== 'line',
    // A compared range can have a period more than the chosen one. That place has no date.
    data: Array.from({ length: placesOf(data) }, (_, i) =>
      i < periods.length ? axisLabel(periods[i], data.granularity, periods) : '',
    ),
  }
  // The height of a bar is its value, so its axis starts at 0.
  const yAxis = {
    ...valueAxis(theme),
    ...rangeOf(...riders.map((rider) => timeSeries(data, rider.riderId))),
    scale: data.kind !== 'timeBars',
    ...(isBelowZero && { boundaryGap: ['12%', 0] }), // room for the number under the lowest bar
  }
  return {
    grid: GRID,
    xAxis,
    yAxis,
    // Turns dragging into zooming. EChart switches it on, and the icons are never shown.
    toolbox: {
      left: -100,
      feature: {
        dataZoom: {
          // Points outside the zoom still shape the line. Filtering them out would add gaps.
          filterMode: 'none',
          brushStyle: { color: theme.muted, opacity: 0.15 },
        },
      },
    },
    dataZoom: [DATES_ZOOM],
    series: riders.flatMap((rider) => riderSeries(data, rider, showAverage, theme)),
    ...(data.dots && dotsRow(data, data.dots, riders, xAxis, yAxis, showAverage, theme)),
    ...(data.lineMetrics && metricAxes(data, data.lineMetrics, riders, showAverage, theme)),
  }
}

/**
 * Zooms the date axes, of both rows when there are dots: ECharts zooms axes together when one zoom covers them all.
 * Not for the mouse. The drag tool has zooms of its own, and those would also filter by value.
 */
const DATES_ZOOM = { id: 'dates', type: 'inside', xAxisIndex: 'all', filterMode: 'none', disabled: true }

type AxisLine = { values: (number | null)[]; low?: (number | null)[] | null; high?: (number | null)[] | null }

/**
 * The range of all the values on an axis, so that it stays the same when a zoom filters the points. Compared one by
 * one: a roster over many years has more values than Math.min() can take.
 */
function rangeOf(...lines: AxisLine[]) {
  let [dataMin, dataMax] = [Infinity, -Infinity]
  for (const { values, low, high } of lines) {
    for (const list of low && high ? [values, low, high] : [values]) {
      for (const value of list) {
        if (value === null) continue
        dataMin = Math.min(dataMin, value)
        dataMax = Math.max(dataMax, value)
      }
    }
  }
  return dataMin > dataMax ? { dataMin: undefined, dataMax: undefined } : { dataMin, dataMax }
}

/** An axis for each metric: the first at the left, the second at the right, and the next ones outside them. */
function metricAxes(
  data: TimeData,
  metrics: Metric[],
  lines: ChartLine[],
  showAverage: boolean,
  theme: Theme,
): EChartsCoreOption {
  const axis = valueAxis(theme)
  const [left, right] = [Math.ceil(lines.length / 2), Math.floor(lines.length / 2)]
  return {
    // Fixed sides, because the axes are at fixed distances.
    grid: { left: left * AXIS_WIDTH, right: Math.max(16, right * AXIS_WIDTH), top: 30, bottom: 34, outerBoundsMode: 'none' },
    yAxis: lines.map((line, i) => ({
      ...axis,
      ...rangeOf(timeSeries(data, line.riderId)),
      scale: true,
      position: i % 2 === 0 ? 'left' : 'right',
      offset: Math.floor(i / 2) * AXIS_WIDTH,
      name: `${AXIS_MARKS[line.shape]} ${metrics[line.riderId].unit || initials(metrics[line.riderId].name)}`,
      nameGap: 10,
      nameTextStyle: { color: theme.riders[line.color], fontSize: 11 },
      axisLine: { show: true, lineStyle: { color: theme.riders[line.color] } },
      axisLabel: { ...axis.axisLabel, formatter: shortNumber },
      splitLine: { ...axis.splitLine, show: i === 0 },
    })),
    series: lines.flatMap((line, i) =>
      riderSeries(data, line, showAverage, theme).map((series) => ({ ...series, yAxisIndex: i })),
    ),
  }
}

/** Over the axis of a metric without a unit: "IF" for "Intensity factor (IF)", "VI" for "Variability index". */
const initials = (name: string) =>
  /\(([A-Z]+)\)/.exec(name)?.[1] ??
  name
    .replace(/ \(.*/, '')
    .split(' ')
    .map((word) => word[0].toUpperCase())
    .join('')

/** "12k" instead of "12,000", which would be wider than its axis. */
const shortNumber = (value: number) => (Math.abs(value) >= 1000 ? `${formatValue(value / 1000)}k` : formatValue(value))

/** What a zoom changes in the drawn `option`, to merge into it. An empty zoom puts everything back. */
export function zoomedOption(option: EChartsCoreOption, zoom: ZoomRange[]): EChartsCoreOption {
  const dates = zoom.find(isDates)
  const only = dates && dates.startValue === dates.endValue ? dates.startValue : undefined
  return {
    yAxis: zoomedLabels(option, zoom),
    // With one period the date axis has no length, and ECharts puts every period in its middle: the points, and what
    // the tooltip finds there. So the others are filtered out. One period has no line that could get a gap.
    dataZoom: [{ ...DATES_ZOOM, filterMode: only === undefined ? 'none' : 'filter' }],
    series: (option.series as DrawnSeries[]).map(({ type, data }) =>
      type === 'line' ? { data: only === undefined ? data : onePeriod(data, only) } : {},
    ),
  }
}

/** The data of the lines across gaps has pairs, not an item per period. One period has no gap to cross. */
const onePeriod = (data: DrawnSeries['data'], only: number) =>
  Array.isArray(data[0]) ? [] : data.map((item, i) => (i === only ? marked(item) : item))

type DrawnSeries = { type: string; data: (number | null | { value: number | null; symbol: string })[] }

/** The point with the marker of its series: without a line nothing else would show it. */
const marked = (item: DrawnSeries['data'][number]) => (item !== null && typeof item === 'object' ? { value: item.value } : item)

/** Whether this is the zoom of a date axis, not of a value axis. */
export const isDates = (range: ZoomRange) => range.dataZoomId.includes('xAxis')

/**
 * The labels of the value axes for a zoom. ECharts also puts a tick at each end of a zoomed axis, at the raw value
 * where the drag ended. An axis that is not zoomed gets its own labels back.
 */
function zoomedLabels(option: EChartsCoreOption, zoom: ZoomRange[]) {
  type Axis = { splitNumber: number; axisLabel: { formatter?: (value: number) => string } }
  const axes = [option.yAxis as Axis | Axis[]].flat()
  return axes.map(({ splitNumber, axisLabel: { formatter } }, i) => {
    const range = zoom.find((z) => z.dataZoomId.endsWith(`_yAxis${i}`))
    return { axisLabel: { formatter: range ? stepLabel(range, splitNumber, formatter === shortNumber) : (formatter ?? null) } }
  })
}

/** Labels only the round ticks between the raw ends, with all their decimals, so no two are the same. */
function stepLabel({ startValue, endValue }: ZoomRange, splitNumber: number, isShort: boolean) {
  const [low, high] = [startValue!, endValue!]
  // A flat box has no height. ECharts then shows from half the value.
  const span = high - low || Math.abs(low) / 2 || 1
  // ECharts puts its ticks at multiples of this power of 10.
  const exponent = Math.floor(Math.log10(span / splitNumber))
  const unit = 10 ** exponent
  const text = (value: number, decimals: number) =>
    value.toLocaleString('en-US', { maximumFractionDigits: Math.max(0, decimals) })
  return (value: number) => {
    const round = Number((Math.round(value / unit) * unit).toFixed(Math.max(0, -exponent)))
    if (Math.abs(value - round) > unit * 1e-6) return ''
    return isShort && Math.abs(round) >= 1000 ? `${text(round / 1000, 3 - exponent)}k` : text(round, -exponent)
  }
}

/** The line, and under it a low row of dots with an axis of its own. Both rows show and zoom to the same dates. */
function dotsRow(
  data: TimeData,
  dots: Metric,
  riders: ChartRider[],
  xAxis: ReturnType<typeof categoryAxis> & { data: string[] },
  yAxis: object,
  showAverage: boolean,
  theme: Theme,
): EChartsCoreOption {
  // Fixed sides, not fitted to the labels: the same day must be at the same place in both rows.
  const sides = { left: 36, right: 20, outerBoundsMode: 'none' }
  const bottom = xAxis.data.some((label) => label.includes('\n')) ? 34 : 20
  return {
    grid: [
      { ...sides, top: 12, bottom: bottom + DOTS_HEIGHT + 26 },
      { ...sides, height: DOTS_HEIGHT, bottom },
    ],
    xAxis: [
      { ...xAxis, axisLabel: { show: false } },
      { ...xAxis, gridIndex: 1 },
    ],
    yAxis: [
      yAxis,
      {
        ...yAxis,
        ...rangeOf(...riders.map((rider) => ({ values: dotSeries(data, rider.riderId) }))),
        gridIndex: 1,
        splitNumber: 2,
        name: `${dots.name} [${dots.unit}]`,
        nameGap: 6,
        nameTextStyle: { color: theme.muted, fontSize: 11, align: 'left', padding: [0, 0, 0, -sides.left] },
      },
    ],
    axisPointer: { link: [{ xAxisIndex: 'all' }] },
    series: [
      ...riders.flatMap((rider) => riderSeries(data, rider, showAverage, theme)),
      ...riders.map((rider) => ({
        type: 'scatter',
        name: rider.name,
        xAxisIndex: 1,
        yAxisIndex: 1,
        symbol: MARKERS[rider.shape],
        symbolSize: 5,
        itemStyle: { color: theme.riders[rider.color] },
        data: dotSeries(data, rider.riderId),
      })),
    ],
  }
}

function riderSeries(data: TimeData, rider: ChartLine, showAverage: boolean, theme: Theme): object[] {
  const { values, low, high } = timeSeries(data, rider.riderId)
  const color = theme.riders[rider.color]
  const mean = showAverage ? average(values) : null
  const averageLine = mean !== null && {
    markLine: {
      silent: true,
      symbol: 'none',
      label: { show: false },
      lineStyle: { color, type: [6, 4], width: 1.5, opacity: 0.8 },
      data: [{ yAxis: mean }],
    },
  }
  const base = { name: rider.name, itemStyle: { color }, ...averageLine }
  if (data.kind === 'scatter') {
    return [{ ...base, type: 'scatter', symbol: MARKERS[rider.shape], symbolSize: 8, data: values }]
  }
  if (data.kind === 'timeBars') {
    const hasLabels = values.length <= MAX_LABELLED_BARS
    return [
      {
        ...base,
        type: 'bar',
        barMaxWidth: 36,
        label: { show: hasLabels, position: 'top', color: theme.text, fontSize: 11 },
        labelLayout: { hideOverlap: true },
        data: values.map((value) => barItem(value, value, rider, theme)),
      },
    ]
  }
  const line = {
    ...base,
    type: 'line',
    connectNulls: false,
    smooth: 0.3,
    smoothMonotone: 'x',
    symbol: HOLLOW_MARKERS[rider.shape],
    symbolSize: 6,
    showAllSymbol: true,
    lineStyle: { color, width: 2, type: DASHES[rider.dash ?? rider.shape] },
    data: values.map((value, i) => ({
      value,
      symbol: isMarked(values, i) ? HOLLOW_MARKERS[rider.shape] : 'none',
    })),
  }
  const smooth = data.joinsShortGaps ? 0 : line.smooth
  const lines = data.joinsShortGaps ? [...gapLine(values, color), { ...line, smooth, ...dayMarkers(rider, values) }] : [line]
  return low && high ? [...band(rider, low, high, color, smooth), ...lines] : lines
}

/** The days with their markers: hollow in a month, small and filled in longer ranges, and in the longest only for a day alone. */
function dayMarkers({ shape }: ChartRider, values: (number | null)[]) {
  if (values.length <= MAX_MARKED_PERIODS) return { symbol: HOLLOW_MARKERS[shape], symbolSize: 6, data: values }
  if (values.length <= MAX_MARKED_DAYS) return { symbol: MARKERS[shape], symbolSize: 5, data: values }
  const data = values.map((value, i) => ({ value, symbol: isMarked(values, i) ? MARKERS[shape] : 'none' }))
  return { symbol: MARKERS[shape], symbolSize: 4, data }
}

/**
 * The thin lines across short gaps. A series of its own, with only the measured days at both sides of each gap, so no
 * value is made up. Not a markLine: ECharts leaves that out when one of its ends is outside the zoom.
 */
function gapLine(values: (number | null)[], color: string): object[] {
  const gaps = shortGaps(values)
  if (gaps.length === 0) return []
  const line = {
    type: 'line',
    silent: true,
    tooltip: { trigger: 'none' }, // its points are not days, so the tooltip must not count them
    symbol: 'none',
    z: 1, // behind the riders' own lines
    lineStyle: { color, width: 1, opacity: 0.35 },
    // The null keeps one gap from being joined to the next.
    data: gaps.flatMap(([from, to]) => [[from, values[from]], [to, values[to]], [to, null]]),
  }
  return [line]
}

/** The measured days at both sides of each short gap, by their place. */
export function shortGaps(values: (number | null)[]): [from: number, to: number][] {
  const measured = values.flatMap((value, i) => (value === null ? [] : [i]))
  return measured.slice(1).flatMap((to, n): [number, number][] => {
    const missing = to - measured[n] - 1
    return missing >= 1 && missing <= MAX_JOINED_DAYS ? [[measured[n], to]] : []
  })
}

/** A value between two gaps has no line to show it, so it always gets a marker. */
export function isMarked(values: (number | null)[], i: number): boolean {
  if (values.length <= MAX_MARKED_PERIODS) return true
  return (values[i - 1] ?? null) === null && (values[i + 1] ?? null) === null
}

/** The area between the lowest and highest value: an invisible line at `low`, with the difference stacked on it. */
function band(rider: ChartRider, low: (number | null)[], high: (number | null)[], color: string, smooth: number) {
  const base = {
    type: 'line',
    stack: `band-${rider.riderId}`,
    stackStrategy: 'all', // also below zero degrees
    symbol: 'none',
    silent: true,
    smooth,
    smoothMonotone: 'x',
    lineStyle: { opacity: 0 },
  }
  const height = high.map((top, i) => {
    const bottom = low[i]
    return top === null || bottom === null ? null : top - bottom
  })
  return [
    { ...base, data: low },
    { ...base, data: height, areaStyle: { color, opacity: 0.14 } },
  ]
}

// --- Bars

/**
 * Metrics with one unit share an axis. With different units there is no axis they could share, so each metric is
 * drawn against its own highest rider, and the numbers are on the bars. Metrics with the same `scale` share theirs.
 * Values below zero go down from a line at 0.
 */
function barsOption(data: TotalsData, riders: ChartRider[], groupBy: GroupBy, theme: Theme): EChartsCoreOption {
  const { metrics } = data
  const rows = riders.map((rider) => ({ rider, values: totals(data, rider.riderId) }))
  const sharesUnit = metrics.every((m) => m.unit === metrics[0].unit)
  const tops = highest(data, riders, Math.abs)
  const height = (value: number | null, metric: number) => (sharesUnit ? value : share(value, tops[metric]))
  const bars = riders.length * metrics.length
  const hasLabels = bars <= MAX_LABELLED_BARS
  const heights = rows.flatMap(({ values }) => values.map((v, i) => height(v, i) ?? 0))
  const isBelowZero = heights.some(isNegative)
  // The metrics of a user's own graph have short names for here. They wrap or stand upright, so none is left out.
  const isOwn = metrics.some((m) => m.label !== undefined)
  const isMixedByRider = groupBy === 'riders' && !sharesUnit && hasLabels
  const isValueUpright = (isOwn || isMixedByRider) && bars > MAX_FLAT_VALUES
  const isCrowded = isOwn && groupBy === 'riders' && bars > MAX_WRAPPED_BARS
  const hasUnits = isCrowded && !(sharesUnit && isBelowZero) // under a bar there is no room for it
  const bar = (rider: ChartRider, value: number | null, metric: number) => {
    const item = barItem(height(value, metric), value, rider, theme, hasUnits ? metrics[metric].unit : '')
    // Upright text under a bar ends at the bar.
    return isValueUpright && isNegative(value) ? { ...item, label: { ...item.label, align: 'right' } } : item
  }
  const base = {
    type: 'bar',
    barMaxWidth: 36,
    barGap: '15%',
    label: { show: hasLabels, position: 'top', color: theme.text, fontSize: 11 },
    labelLayout: { hideOverlap: true },
  }
  if (isValueUpright) Object.assign(base.label, { rotate: 90, align: 'left', verticalAlign: 'middle' })
  // A ready-made chart can have a distance of six digits.
  const grid = isValueUpright ? { ...GRID, top: hasUnits ? 58 : isOwn ? 44 : 52 } : GRID
  const axis = isBelowZero ? lowAxis(theme) : categoryAxis(theme)
  const isUpright = isOwn && (groupBy === 'riders' || metrics.length > MAX_FLAT_LABELS)
  const labels = metrics.map((m) => {
    const name = m.label ?? m.name
    if (isCrowded) return name
    const text = sharesUnit || name.startsWith(`${m.unit} `) ? name : withUnit(name, m.unit)
    return isOwn ? wrap(text, isUpright ? 18 : 11) : text
  })
  // Room for the number under the lowest bar. Upright names leave the bars little height, so it is a larger part of it.
  const room = !isValueUpright ? 0.2 : groupBy === 'metrics' ? 0.4 : 1.1
  const yAxis = sharesUnit
    ? { ...valueAxis(theme), ...(isBelowZero && { boundaryGap: [roomBelow(rows.flatMap((r) => r.values), room), 0] }) }
    : { type: 'value', show: false, ...sharedRange(heights) }
  const everyName = { interval: 0, hideOverlap: false }
  const upright = { ...everyName, rotate: 90, fontSize: 10, lineHeight: 11 }
  const zeroLine = isBelowZero && {
    markLine: {
      silent: true,
      symbol: 'none',
      label: { show: false },
      lineStyle: { color: theme.muted, type: 'solid', width: 1 },
      data: [{ yAxis: 0 }],
    },
  }

  if (groupBy === 'metrics') {
    return {
      grid,
      xAxis: { ...axis, axisLabel: { ...axis.axisLabel, ...(isUpright ? upright : isOwn && everyName) }, data: labels },
      yAxis,
      series: rows.map(({ rider, values }, n) => ({
        ...base,
        ...(n === 0 && zeroLine),
        name: rider.name,
        data: values.map((v, i) => bar(rider, v, i)),
      })),
    }
  }
  // Every rider has all the names, so a user's own stand upright, and so do those of a ready-made chart with many bars.
  const isNameUpright = isOwn || bars > MAX_FLAT_LABELS
  const hasNames = isOwn ? hasLabels : bars <= MAX_UPRIGHT_NAMES
  const hasKey = !isOwn && !hasNames
  const metricLabel = {
    ...axis.axisLabel,
    ...(isNameUpright ? upright : { ...everyName, overflow: 'break', width: 54 }),
    show: hasNames,
  }
  const longestLine = Math.max(...labels.flatMap((label) => label.split('\n')).map((text) => text.length))
  return {
    // Long names can take more than ECharts allows by itself.
    grid: isOwn ? { ...grid, outerBoundsClampHeight: '10%' } : hasKey ? { ...grid, bottom: 24 } : grid,
    xAxis: [
      { ...axis, axisLabel: metricLabel, data: rows.flatMap(() => labels) },
      // The riders' names, on a second line under their bars.
      {
        ...axis,
        position: 'bottom',
        offset: hasNames ? (isNameUpright ? longestLine * 5 + 5 : 32) : 0,
        axisLine: { show: false },
        axisLabel: { ...axis.axisLabel, color: theme.text, fontWeight: 600 },
        splitLine: { show: true, lineStyle: { color: theme.grid } },
        axisPointer: { show: false },
        data: rows.map((r) => r.rider.name),
        // Part of the drawing, so it is also in print and in a downloaded picture.
        ...(hasKey && {
          name: `Left to right: ${labels.join(' · ')}`,
          nameLocation: 'middle',
          nameGap: 26,
          nameTextStyle: { color: theme.muted, fontSize: 11 },
        }),
      },
    ],
    yAxis,
    series: [{ ...base, ...zeroLine, data: rows.flatMap(({ rider, values }) => values.map((v, i) => bar(rider, v, i))) }],
  }
}

const isNegative = (value: number | null) => value !== null && value < 0

/** One bar: how high it is drawn, and its value. Below zero it is upside down, with its number under it. */
function barItem(height: number | null, value: number | null, rider: ChartRider, theme: Theme, unit = '') {
  const formatter = value === null ? '' : formatValue(value, unit)
  const itemStyle = barStyle(rider, theme)
  return isNegative(value)
    ? { value: height, itemStyle: { ...itemStyle, borderRadius: [0, 0, 4, 4] }, label: { formatter, position: 'bottom' } }
    : { value: height, itemStyle, label: { formatter } }
}

/**
 * For `boundaryGap`: this part of the height, from the lowest bar to the highest or to 0. ECharts takes a part of the
 * distance between the values, which is almost nothing when all are about as cold.
 */
function roomBelow(values: (number | null)[], part: number): number {
  const present = values.filter((v) => v !== null)
  const [low, high] = [Math.min(...present), Math.max(...present)]
  return (part * (Math.max(0, high) - low)) / (high - low || Math.abs(low))
}

/** From 0 to 1, or further down to the lowest bar, with room for the number under it. */
function sharedRange(heights: number[]) {
  const [low, high] = [Math.min(0, ...heights), heights.some((h) => h > 0) ? 1 : 0]
  return low === 0 ? { min: 0, max: 1 } : { min: low - (high - low) * 0.15, max: high }
}

/**
 * Starts a new line at a space when a line would be longer than this, but not in "5 s". ECharts itself also breaks
 * before a comma or a "]".
 */
function wrap(text: string, characters: number): string {
  const lines = ['']
  for (const word of text.replace(/(\d) /g, '$1\u00a0').split(' ')) {
    const longer = `${lines.at(-1)} ${word}`.trim()
    if (longer.length <= characters || lines.at(-1) === '') lines[lines.length - 1] = longer
    else lines.push(word)
  }
  return lines.join('\n')
}

function barStyle({ color, shape }: ChartRider, theme: Theme) {
  const decal = shape === 0 ? undefined : { symbol: MARKERS[shape], symbolSize: 0.7, color: 'rgba(255, 255, 255, 0.75)' }
  return { color: theme.riders[color], borderRadius: [4, 4, 0, 0], decal }
}

// --- Radar

/**
 * A line on polar axes, not ECharts' own radar: that one draws a missing value in the centre, as if it were 0.
 * Each metric is drawn against its own highest rider, or with benchmark levels against the highest level. The levels
 * are close together, so the centre is then half of that level, or less when a rider is lower.
 */
function radarOption(data: TotalsData, riders: ChartLine[], theme: Theme): EChartsCoreOption {
  const levels = data.kind === 'radar' ? data.levels : undefined
  const tops = levels ? levels.at(-1)!.values : highest(data, riders)
  const names = data.metrics.map((m) => m.name)
  const lines = riders.map((rider) => totals(data, rider.riderId).map((v, i) => share(v, tops[i])))
  const drawn = lines.flat().filter((v) => v !== null)
  const centre = levels ? Math.min(0.5, Math.floor(Math.min(...drawn, 1) * 10) / 10) : 0
  return {
    polar: { center: ['50%', '52%'], radius: '74%' },
    // Numbers, not categories: ECharts cuts a category axis off one step before the full circle.
    angleAxis: {
      ...valueAxis(theme),
      min: 0,
      max: names.length,
      interval: 1,
      axisTick: { show: false },
      axisLabel: { ...valueAxis(theme).axisLabel, formatter: (i: number) => names[i] ?? '' },
    },
    radiusAxis: {
      ...valueAxis(theme),
      min: centre,
      max: Math.max(1, ...drawn),
      axisTick: { show: false },
      axisLabel: { show: false },
    },
    series: [
      ...levelAreas(levels ?? [], tops, theme),
      ...riders.map((rider, i) => ({
        type: 'line',
        coordinateSystem: 'polar',
        name: rider.name,
        connectNulls: false,
        clip: false, // clipping would cut the markers on the edge
        symbol: HOLLOW_MARKERS[rider.shape],
        symbolSize: 6,
        showAllSymbol: true,
        itemStyle: { color: theme.riders[rider.color] },
        lineStyle: { color: theme.riders[rider.color], width: 2, type: DASHES[rider.dash ?? rider.shape] },
        data: closed(lines[i]),
      })),
    ],
  }
}

/** Points as [distance, position], with the first one again at the end. */
const closed = (values: (number | null)[]) => [...values, values[0]].map((v, i) => [v, i])

/** Each area covers the middle of the one before, so the highest level comes first and what stays visible is a ring. */
function levelAreas(levels: Level[], tops: number[], theme: Theme): object[] {
  return levels
    .map(({ name, values }, i) => ({
      type: 'line',
      coordinateSystem: 'polar',
      name,
      silent: true,
      emphasis: { disabled: true }, // or they fade under the mouse
      symbol: 'none',
      z: 1, // behind the riders
      lineStyle: { color: theme.levelEdge, width: 1 },
      areaStyle: { color: theme.levels[i], opacity: 1 },
      data: closed(values.map((v, m) => share(v, tops[m]))),
    }))
    .reverse()
}

/** Each metric's highest value among the riders, or that of all the metrics on its `scale`. `sizeOf` can count both sides of 0. */
function highest(data: TotalsData, riders: ChartRider[], sizeOf = (value: number) => value): number[] {
  const tops = data.metrics.map((_, i) => Math.max(0, ...riders.map((r) => sizeOf(totals(data, r.riderId)[i] ?? 0))))
  return data.metrics.map(({ scale }, i) =>
    scale === undefined ? tops[i] : Math.max(...tops.filter((_, other) => data.metrics[other].scale === scale)),
  )
}

const share = (value: number | null, top: number) => (value === null ? null : top > 0 ? value / top : 0)

// --- Look

type Theme = ReturnType<typeof readTheme>

/** ECharts can't read CSS variables, so their values are read here. */
export function readTheme() {
  const style = getComputedStyle(document.documentElement)
  const token = (name: string) => style.getPropertyValue(name).trim()
  return {
    riders: Array.from({ length: RIDER_COLORS }, (_, i) => token(`--rider-color-${i + 1}`)),
    levels: Array.from({ length: 5 }, (_, i) => token(`--benchmark-${i + 1}`)),
    levelEdge: token('--color-surface'),
    text: token('--color-text'),
    muted: token('--color-text-subtle'),
    grid: token('--color-border'),
    ink: token('--color-ink'),
    font: token('--font-sans'),
  }
}

const GRID = { left: 4, right: 16, top: 20, bottom: 4, outerBoundsMode: 'same', outerBoundsContain: 'axisLabel' }

const categoryAxis = (theme: Theme) => ({
  type: 'category',
  axisTick: { show: false },
  axisLine: { lineStyle: { color: theme.grid } },
  axisLabel: { color: theme.muted, fontSize: 11, hideOverlap: true },
})

/** At the bottom of the chart, also when there are values below 0. */
const lowAxis = (theme: Theme) => {
  const axis = categoryAxis(theme)
  return { ...axis, axisLine: { ...axis.axisLine, onZero: false } }
}

const valueAxis = (theme: Theme) => ({
  type: 'value',
  splitNumber: 4,
  axisLine: { show: false },
  axisLabel: { color: theme.muted, fontSize: 11 },
  splitLine: { lineStyle: { color: theme.grid } },
})
