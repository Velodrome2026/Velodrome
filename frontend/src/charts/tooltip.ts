import { periodName } from '../lib/dates'
import type { ChartRider } from '../riders/riders'
import { riderColor, SHAPE_PATHS } from '../riders/shapes'
import { dotSeries, formatValue, isTimeData, timeSeries, totals, type ChartData } from './chartData'
import type { GroupBy } from './options'
import styles from './tooltip.module.css'

export type Tooltip = { title: string; note?: string; rows: { rider: ChartRider; name: string; value: string }[] }

const text = (value: number | null, unit: string) => (value === null ? 'No data' : formatValue(value, unit))

/** What the tooltip says at a position on the axis: a period, a metric, or one bar of a rider. */
export function buildTooltip(data: ChartData, riders: ChartRider[], index: number, groupBy: GroupBy): Tooltip {
  if (isTimeData(data)) {
    const { metric, dots } = data
    return {
      title: periodName(data.summary.periods[index], data.granularity),
      rows: riders.map((rider) => {
        const { values, low, high } = timeSeries(data, rider.riderId)
        const [from, to] = [low?.[index] ?? null, high?.[index] ?? null]
        const range = from !== null && to !== null ? ` (${formatValue(from)} to ${formatValue(to)})` : ''
        const dot = dots ? dotSeries(data, rider.riderId)[index] : null
        const beside = dot === null ? '' : ` · ${formatValue(dot, dots!.unit)}`
        return { rider, name: rider.name, value: text(values[index], metric.unit) + range + beside }
      }),
    }
  }
  const { metrics } = data
  if (data.kind === 'bars' && groupBy === 'riders') {
    const rider = riders[Math.floor(index / metrics.length)]
    const values = totals(data, rider.riderId)
    return { title: rider.name, rows: metrics.map((m, i) => ({ rider, name: m.name, value: text(values[i], m.unit) })) }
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
      value: text(totals(data, rider.riderId)[metric], metrics[metric].unit),
    })),
  }
}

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
