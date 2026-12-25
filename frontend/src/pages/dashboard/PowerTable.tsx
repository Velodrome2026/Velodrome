import { isLoaded, totals, type ChartLine, type Level, type TotalsData } from '../../charts/chartData'
import { PERIOD_NAMES } from '../../charts/export/table'
import { SegmentedControl } from '../../components/SegmentedControl'
import { RiderMark } from '../../riders/RiderMark'
import styles from './PowerTable.module.css'
import { useTableChoices, type Sort } from './tableChoices'

type Props = {
  data: TotalsData
  levels: Level[]
  riders: ChartLine[]
  /** From useTableChoices() above the card, to keep the choices while other values load. The card removes the table then. */
  choices?: ReturnType<typeof useTableChoices>
}

/** Made once: making one for each of thousands of cells takes longer than drawing them. */
const [WATTS, WATTS_PER_KG] = [0, 2].map(
  (digits) => new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }),
)

/** Riders, or the periods of one rider, by duration. A value above the chosen benchmark level has a colour, and an arrow and bold text. */
export function PowerTable({ data, levels, riders, choices }: Props) {
  const own = useTableChoices()
  const { levelName, setLevelName, sort, setSort } = choices ?? own
  const level = levels.find((l) => l.name === levelName)!
  const { metrics } = data
  const { unit } = metrics[0]
  const period = riders[0]?.period
  const { format } = unit === 'W' ? WATTS : WATTS_PER_KG
  const rows = sortRows(riders.map((rider) => ({ rider, values: totals(data, rider.riderId) })), sort)

  /** The best values first, then the other way around. Names start from A, and periods from the oldest. */
  function sortBy(column: Sort['column']) {
    setSort({ column, isDescending: sort?.column === column ? !sort.isDescending : column !== 'name' })
  }

  const header = (column: Sort['column'], name: string) => {
    const direction = sort?.column === column ? (sort.isDescending ? 'descending' : 'ascending') : undefined
    return (
      <th key={column} scope="col" aria-sort={direction}>
        <button type="button" className={styles.sort} title={`Sort by ${name}`} onClick={() => sortBy(column)}>
          {name}
          <span aria-hidden="true" className={styles.direction}>
            {direction && (direction === 'descending' ? '↓' : '↑')}
          </span>
        </button>
      </th>
    )
  }

  return (
    <div className={styles.frame}>
      <div className={styles.controls}>
        <span className={styles.hint}>
          <span className={styles.example}>▲ Bold</span> above the {levelName} percentile
        </span>
        <SegmentedControl
          label="Benchmark percentile"
          options={levels.map(({ name }) => ({ value: name, label: name }))}
          value={levelName}
          onChange={setLevelName}
        />
      </div>
      {/* Ten columns are wider than a small card. It can be focused, so the arrow keys scroll it. */}
      <div className={styles.scroll} role="group" aria-label={`Best powers in ${unit}`} tabIndex={0} data-scrolls={period !== undefined}>
        <table className={styles.table}>
          <thead>
            <tr>
              {header('name', period ? PERIOD_NAMES[period.granularity] : 'Cyclist')}
              {metrics.map((metric, i) => header(i, metric.name))}
            </tr>
            <tr className={styles.level}>
              <th scope="row">{levelName} percentile</th>
              {level.values.map((value, i) => (
                <td key={i}>{format(value)}</td>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ rider, values }) => (
              <tr key={rider.riderId}>
                <th scope="row">
                  <span className={styles.rider}>
                    <RiderMark color={rider.color} shape={rider.shape} />
                    {rider.name}
                  </span>
                </th>
                {isLoaded(data, rider.riderId) ? (
                  values.map((value, i) => <PowerCell key={i} value={value} level={level.values[i]} format={format} />)
                ) : (
                  <td colSpan={metrics.length} className={styles.loading}>
                    Loading
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

type CellProps = { value: number | null; level: number; format: (value: number) => string }

function PowerCell({ value, level, format }: CellProps) {
  if (value === null) {
    return (
      <td>
        <span aria-hidden="true">–</span>
        <span className="visually-hidden">No data</span>
      </td>
    )
  }
  if (value <= level) return <td>{format(value)}</td>
  return (
    <td className={styles.above}>
      <span aria-hidden="true">▲ </span>
      {format(value)}
      <span className="visually-hidden"> above</span>
    </td>
  )
}

type Row = { rider: ChartLine; values: (number | null)[] }

/** Rows without a value come last, in both directions. */
function sortRows(rows: Row[], sort: Sort | null): Row[] {
  if (!sort) return rows
  const { column, isDescending } = sort
  const sign = isDescending ? -1 : 1
  return rows.toSorted((a, b) => {
    if (column === 'name') return sign * nameKey(a.rider).localeCompare(nameKey(b.rider))
    const [x, y] = [a.values[column], b.values[column]]
    if (x === null || y === null) return Number(x === null) - Number(y === null)
    return sign * (x - y)
  })
}

/** Periods sort by their first day, not by their name: 12/2023 comes before 01/2024. */
const nameKey = ({ name, period }: ChartLine) => period?.day ?? name
