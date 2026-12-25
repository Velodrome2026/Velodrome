import type { EChartsCoreOption } from 'echarts/core'
import { axisLabel } from '../lib/dates'
import type { ChartRider } from '../riders/riders'
import { RIDER_COLORS } from '../riders/state'
import { average, dotSeries, formatValue, isTimeData, placesOf, timeSeries, totals, type ChartData, type ChartLine, type Level, type Metric, type TimeData, type TotalsData } from './chartData'
import { buildTooltip, renderTooltip } from './tooltip'

/** Which bars stand together: those of one metric, or those of one rider. */
export type GroupBy = 'metrics' | 'riders'
export type ChartSettings = { showAverage: boolean; groupBy: GroupBy }

/** With more periods than this, a marker on every point would hide the line. */
const MAX_MARKED_PERIODS = 31
/** With more bars than this, the text on and under them would overlap. The tooltip still has every number. */
const MAX_LABELLED_BARS = 18
/** Longer names of metrics under the bars go on more lines. */
const MAX_LABEL_CHARACTERS = 14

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
  const xAxis = {
    ...categoryAxis(theme),
    boundaryGap: data.kind !== 'line',
    // A compared range can have a period more than the chosen one. That place has no date.
    data: Array.from({ length: placesOf(data) }, (_, i) =>
      i < periods.length ? axisLabel(periods[i], data.granularity, periods) : '',
    ),
  }
  // The height of a bar is its value, so its axis starts at 0.
  const yAxis = { ...valueAxis(theme), scale: data.kind !== 'timeBars' }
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
    series: riders.flatMap((rider) => riderSeries(data, rider, showAverage, theme)),
    ...(data.dots && dotsRow(data, data.dots, riders, xAxis, yAxis, showAverage, theme)),
    ...(data.lineMetrics && metricAxes(data, data.lineMetrics, riders, showAverage, theme)),
  }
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
      scale: true,
      position: i % 2 === 0 ? 'left' : 'right',
      offset: Math.floor(i / 2) * AXIS_WIDTH,
      name: `${AXIS_MARKS[line.shape]} ${metrics[line.riderId].unit}`.trim(),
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

/** "12k" instead of "12,000", which would be wider than its axis. */
const shortNumber = (value: number) => (Math.abs(value) >= 1000 ? `${formatValue(value / 1000)}k` : formatValue(value))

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
        gridIndex: 1,
        splitNumber: 2,
        name: `${dots.name} [${dots.unit}]`,
        nameGap: 6,
        nameTextStyle: { color: theme.muted, fontSize: 11, align: 'left', padding: [0, 0, 0, -sides.left] },
      },
    ],
    axisPointer: { link: [{ xAxisIndex: 'all' }] },
    // Not for the mouse: ECharts zooms axes together when one zoom covers them both.
    dataZoom: [{ type: 'inside', xAxisIndex: [0, 1], filterMode: 'none', disabled: true }],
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
        itemStyle: barStyle(rider, theme),
        label: { show: hasLabels, position: 'top', color: theme.text, fontSize: 11 },
        labelLayout: { hideOverlap: true },
        data: values.map((value) => ({ value, label: { formatter: value === null ? '' : formatValue(value) } })),
      },
    ]
  }
  const line = {
    ...base,
    type: 'line',
    connectNulls: false,
    smooth: 0.3,
    smoothMonotone: 'x',
    symbolSize: 6,
    showAllSymbol: true,
    lineStyle: { color, width: 2, type: DASHES[rider.dash ?? rider.shape] },
    data: values.map((value, i) => ({
      value,
      symbol: isMarked(values, i) ? HOLLOW_MARKERS[rider.shape] : 'none',
    })),
  }
  return low && high ? [...band(rider, low, high, color), line] : [line]
}

/** A value between two gaps has no line to show it, so it always gets a marker. */
export function isMarked(values: (number | null)[], i: number): boolean {
  if (values.length <= MAX_MARKED_PERIODS) return true
  return (values[i - 1] ?? null) === null && (values[i + 1] ?? null) === null
}

/** The area between the lowest and highest value: an invisible line at `low`, with the difference stacked on it. */
function band(rider: ChartRider, low: (number | null)[], high: (number | null)[], color: string) {
  const base = {
    type: 'line',
    stack: `band-${rider.riderId}`,
    stackStrategy: 'all', // also below zero degrees
    symbol: 'none',
    silent: true,
    smooth: 0.3,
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
 */
function barsOption(data: TotalsData, riders: ChartRider[], groupBy: GroupBy, theme: Theme): EChartsCoreOption {
  const { metrics } = data
  const rows = riders.map((rider) => ({ rider, values: totals(data, rider.riderId) }))
  const sharesUnit = metrics.every((m) => m.unit === metrics[0].unit)
  const tops = highest(data, riders)
  const height = (value: number | null, metric: number) => (sharesUnit ? value : share(value, tops[metric]))
  const bar = (rider: ChartRider, value: number | null, metric: number) => ({
    value: height(value, metric),
    itemStyle: barStyle(rider, theme),
    label: { formatter: value === null ? '' : formatValue(value) },
  })
  const hasLabels = riders.length * metrics.length <= MAX_LABELLED_BARS
  const base = {
    type: 'bar',
    barMaxWidth: 36,
    barGap: '15%',
    label: { show: hasLabels, position: 'top', color: theme.text, fontSize: 11 },
    labelLayout: { hideOverlap: true },
  }
  const axis = categoryAxis(theme)
  const labels = metrics.map((m) => (m.unit && m.unit !== m.name && !sharesUnit ? `${m.name} [${m.unit}]` : m.name))
  const yAxis = sharesUnit ? valueAxis(theme) : { type: 'value', show: false, min: 0, max: 1 }
  // Names of a user's metrics can be long. They wrap, so none is left out.
  const longest = Math.max(...labels.map((label) => label.length))
  const wrapped = { interval: 0, hideOverlap: false, overflow: 'break' }
  const isLong = longest > MAX_LABEL_CHARACTERS

  if (groupBy === 'metrics') {
    return {
      grid: GRID,
      xAxis:
        isLong
          ? { ...axis, axisLabel: { ...axis.axisLabel, ...wrapped, width: labels.length > 4 ? 48 : 68 }, data: labels }
          : { ...axis, data: labels },
      yAxis,
      series: rows.map(({ rider, values }) => ({
        ...base,
        name: rider.name,
        data: values.map((v, i) => bar(rider, v, i)),
      })),
    }
  }
  // Every rider has all the names, so long ones stand upright.
  const upright = { ...wrapped, rotate: 90, width: 100, fontSize: 10, lineHeight: 11 }
  const metricLabel = { ...axis.axisLabel, ...(isLong ? upright : { ...wrapped, width: 54 }), show: hasLabels }
  return {
    grid: GRID,
    xAxis: [
      { ...axis, axisLabel: metricLabel, data: rows.flatMap(() => labels) },
      // The riders' names, on a second line under their bars.
      {
        ...axis,
        position: 'bottom',
        offset: hasLabels ? (isLong ? 108 : 32) : 0,
        axisLine: { show: false },
        axisLabel: { ...axis.axisLabel, color: theme.text, fontWeight: 600 },
        splitLine: { show: true, lineStyle: { color: theme.grid } },
        axisPointer: { show: false },
        data: rows.map((r) => r.rider.name),
      },
    ],
    yAxis,
    series: [{ ...base, data: rows.flatMap(({ rider, values }) => values.map((v, i) => bar(rider, v, i))) }],
  }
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

/** Each metric's highest value among the riders, or that of all the metrics on its `scale`. */
function highest(data: TotalsData, riders: ChartRider[]): number[] {
  const tops = data.metrics.map((_, i) => Math.max(0, ...riders.map((r) => totals(data, r.riderId)[i] ?? 0)))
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

const valueAxis = (theme: Theme) => ({
  type: 'value',
  splitNumber: 4,
  axisLine: { show: false },
  axisLabel: { color: theme.muted, fontSize: 11 },
  splitLine: { lineStyle: { color: theme.grid } },
})
