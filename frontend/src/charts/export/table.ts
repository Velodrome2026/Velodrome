import type { DateRange, Granularity } from '../../api'
import { formatDay, periodName } from '../../lib/dates'
import { dotSeries, formatValue, isTimeData, timeSeries, totals, type ChartData, type ChartLine, type Level, type Metric, type Period } from '../chartData'

/** What every exported file says above the chart or the numbers. */
export type Heading = {
  title: string
  subtitle: string
  dates: DateRange
  /** What the card says about its values, such as which periods are missing. */
  notes?: string[]
  /** The start of the file's name, when the title alone doesn't tell files apart. */
  fileTitle?: string
}

/** A period is not text, so Excel gets a real date. */
export type Cell = string | number | null | Period

/** The numbers of a chart. The first column names the row: a period, or a rider. */
export type Table = { columns: string[]; rows: Cell[][] }

export const PERIOD_NAMES: Record<Granularity, string> = {
  day: 'Day',
  week: 'Week starting',
  month: 'Month',
  year: 'Year',
  range: 'From',
}

/** The benchmark levels behind a radar. */
export const levelsOf = (data: ChartData): Level[] => (data.kind === 'radar' ? (data.levels ?? []) : [])

const withUnit = (name: string, unit: string) => (unit && unit !== name ? `${name} [${unit}]` : name)

/** `riders` are the ones shown in the chart. Every period over time is included, also those without a value. */
export function buildTable(data: ChartData, riders: ChartLine[]): Table {
  if (!isTimeData(data)) {
    const period = riders[0]?.period
    return {
      columns: [period ? PERIOD_NAMES[period.granularity] : 'Rider', ...data.metrics.map((m) => withUnit(m.name, m.unit))],
      rows: [
        ...riders.map((rider) => [rider.period ?? rider.name, ...totals(data, rider.riderId)]),
        ...levelsOf(data).map(({ name, values }) => [`${name} percentile (benchmark)`, ...values]),
      ],
    }
  }
  const { metric, dots, granularity, summary } = data
  const columns = riders.flatMap((rider) => {
    const { values, low, high } = timeSeries(data, rider.riderId)
    return [
      { name: withUnit(rider.name, metric.unit), values },
      ...(low && high
        ? [
            { name: withUnit(`${rider.name} lowest`, metric.unit), values: low },
            { name: withUnit(`${rider.name} highest`, metric.unit), values: high },
          ]
        : []),
      ...(dots
        ? [{ name: withUnit(`${rider.name} ${dots.name.toLowerCase()}`, dots.unit), values: dotSeries(data, rider.riderId) }]
        : []),
    ]
  })
  return {
    columns: [PERIOD_NAMES[granularity], ...columns.map((c) => c.name)],
    rows: summary.periods.map((day, i) => [{ day, granularity }, ...columns.map((c) => c.values[i])]),
  }
}

/** A cell as the app shows it. */
export function cellText(cell: Cell): string {
  if (cell === null) return '–'
  if (typeof cell === 'string') return cell
  return typeof cell === 'number' ? formatValue(cell) : periodName(cell.day, cell.granularity)
}

/** The rows above the names of the columns, in files with numbers. */
export const headingRows = ({ title, subtitle, dates, notes = [] }: Heading): Cell[][] => [
  [title],
  [subtitle],
  [`Dates: ${datesText(dates)}`],
  ...notes.map((note) => [note]),
  [],
]

export const datesText = ({ start, end }: DateRange) => `${formatDay(start)} to ${formatDay(end)}`

/** The units in a chart, each once: "km, m, TSS". */
export function unitsText(data: ChartData): string {
  const metrics: Metric[] = isTimeData(data) ? [data.metric, ...(data.dots ? [data.dots] : [])] : data.metrics
  return [...new Set(metrics.map((m) => m.unit).filter(Boolean))].join(', ')
}
