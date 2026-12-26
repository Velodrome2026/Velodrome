import { formatDay, periodName } from '../lib/dates'
import type { ChartRider } from '../riders/riders'
import { riderColor, SHAPE_PATHS } from '../riders/shapes'
import { bestDays, dotSeries, formatValue, isTimeData, metricOf, timeSeries, totals, unitBeside, type ChartData, type TimeData } from './chartData'
import type { GroupBy } from './options'
import styles from './tooltip.module.css'

export type Tooltip = { title: string; note?: string; rows: { rider: ChartRider; name: string; value: string }[] }

const text = (value: number | null, unit: string) => (value === null ? 'No data' : formatValue(value, unit))

/** What the tooltip says at a position on the axis: a period, a metric, or one bar of a rider. */
export function buildTooltip(data: ChartData, riders: ChartRider[], index: number, groupBy: GroupBy): Tooltip {
  if (isTimeData(data)) {
    const { dots, linePeriods, granularity } = data
    const hasPoint = ({ riderId }: ChartRider) =>
      linePeriods ? linePeriods[riderId][index] !== undefined
      : data.isFiltered ? timeSeries(data, riderId).values[index] !== null
      : true
    return {
      title: linePeriods ? placeName(data, index) : periodName(data.summary.periods[index], granularity),
      rows: riders.filter(hasPoint).map((rider) => {
        const { values, low, high } = timeSeries(data, rider.riderId)
        const unit = unitBeside(metricOf(data, rider.riderId))
        const name = linePeriods ? `${rider.name} · ${periodName(linePeriods[rider.riderId][index], granularity)}` : rider.name
        const [from, to] = [low?.[index] ?? null, high?.[index] ?? null]
        const range = from !== null && to !== null ? ` (${formatValue(from)} to ${formatValue(to)})` : ''
        const dot = dots ? dotSeries(data, rider.riderId)[index] : null
        const beside = dot === null ? '' : ` · ${formatValue(dot, dots!.unit)}`
        return { rider, name, value: text(values[index], unit) + range + beside }
      }),
    }
  }
  const { metrics } = data
  const totalText = (riderId: number, metric: number) => {
    const day = bestDays(data, riderId)[metric]
    return text(totals(data, riderId)[metric], unitBeside(metrics[metric])) + (day ? ` · ${formatDay(day)}` : '')
  }
  if (data.kind === 'bars' && groupBy === 'riders') {
    const rider = riders[Math.floor(index / metrics.length)]
    return { title: rider.name, rows: metrics.map((m, i) => ({ rider, name: m.name, value: totalText(rider.riderId, i) })) }
  }
  // The radar repeats its first metric at the end, to close the shape.
  const metric = index % metrics.length
  return {
    title: metrics[metric].name,
    note:
      data.kind === 'radar' && data.levels
        ? `Benchmarks: ${data.levels.map((l) => `${l.name} ${formatValue(l.values[metric])}`).join(' · ')}`
        : undefined,
    rows: riders.map((rider) => ({
      rider,
      name: rider.name,
      value: totalText(rider.riderId, metric),
    })),
  }
}

/** "Week 3": compared ranges share a place on the axis, not a date. */
const placeName = ({ granularity }: TimeData, index: number) =>
  `${granularity[0].toUpperCase()}${granularity.slice(1)} ${index + 1}`

/** Built from elements, not from an HTML string, so a name can never be read as HTML. */
export function renderTooltip({ title, note, rows }: Tooltip): HTMLElement {
  const root = document.createElement('div')
  root.className = styles.tooltip
  root.append(element('div', styles.title, title))
  const list = element('div', styles.rows)
  list.dataset.columns = rows.length > 12 ? '2' : '1'
  for (const { rider, name, value } of rows) {
    const row = element('div', styles.row)
    row.append(mark(rider), element('span', styles.name, name), element('strong', styles.value, value))
    list.append(row)
  }
  root.append(list)
  if (note) root.append(element('div', styles.benchmarks, note))
  return root
}

function element(tag: string, className: string, content = ''): HTMLElement {
  const node = document.createElement(tag)
  node.className = className
  node.textContent = content
  return node
}

function mark({ color, shape }: ChartRider): SVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 12 12')
  svg.setAttribute('class', styles.mark)
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  path.setAttribute('d', SHAPE_PATHS[shape])
  path.setAttribute('fill', riderColor(color))
  svg.append(path)
  return svg
}
