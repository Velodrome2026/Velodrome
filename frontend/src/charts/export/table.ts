import type { DateRange, Granularity } from '../../api'
import { formatDay, periodName } from '../../lib/dates'
import { bestDays, dotSeries, formatValue, isTimeData, metricOf, placesOf, timeSeries, totals, type ChartData, type ChartLine, type Level, type Metric, type Period } from '../chartData'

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
    // One of the best days has a column with its date beside it.
    const hasDay = data.metrics.map((_, i) => data.summary.results.some((r) => r.series === i && r.top))
    const cells = ({ riderId }: ChartLine) => {
      const days = bestDays(data, riderId)
      return totals(data, riderId).flatMap((value, i): Cell[] => {
        const day = days[i]
        return hasDay[i] ? [value, day === null ? null : { day, granularity: 'day' }] : [value]
      })
    }
    return {
      columns: [
        period ? PERIOD_NAMES[period.granularity] : 'Rider',
        ...data.metrics.flatMap((m, i) => [withUnit(m.name, m.unit), ...(hasDay[i] ? [`${m.name} date`] : [])]),
      ],
      rows: [
        ...riders.map((rider) => [rider.period ?? rider.name, ...cells(rider)]),
        ...levelsOf(data).map(({ name, values }) => [`${name} percentile (benchmark)`, ...values]),
      ],
    }
  }
  const { dots, granularity, summary, linePeriods } = data
  const periodCells = (periods: string[]) =>
    Array.from({ length: placesOf(data) }, (_, i): Cell => (periods[i] ? { day: periods[i], granularity } : null))
  const columns = riders.flatMap((rider): { name: string; values: Cell[] }[] => {
    const { values, low, high } = timeSeries(data, rider.riderId)
    const metric = metricOf(data, rider.riderId)
    return [
      // The first column has the dates of the chosen range. A compared one has its own.
      ...(linePeriods && rider.riderId > 0
        ? [{ name: `${rider.name}: ${PERIOD_NAMES[granularity].toLowerCase()}`, values: periodCells(linePeriods[rider.riderId]) }]
        : []),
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
    rows: periodCells(summary.periods).map((period, i) => [period, ...columns.map((c) => c.values[i] ?? null)]),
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
  const metrics: Metric[] = isTimeData(data)
    ? [...(data.lineMetrics ?? [data.metric]), ...(data.dots ? [data.dots] : [])]
    : data.metrics
  return [...new Set(metrics.map((m) => m.unit).filter(Boolean))].join(', ')
}
