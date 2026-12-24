import { useId, useState, type ReactNode } from 'react'
import { DateField } from '../../components/DateField'
import { CheckIcon, ColumnsIcon } from '../../components/icons'
import { SegmentedControl } from '../../components/SegmentedControl'
import { Select } from '../../components/Select'
import { FIRST_DAY, isoDay, isPastSeason, MAX_WEEKS } from '../../lib/dates'
import { useRiders } from '../../riders/riders'
import { CHART_GROUPS, CHARTS, type ChartId, type Columns } from './charts'
import styles from './ConfigurationPanel.module.css'

type Props = {
  isOpen: boolean
  shown: ChartId[]
  onToggleChart: (id: ChartId) => void
  columns: Columns
  onColumnsChange: (columns: Columns) => void
  /** The saved views, above the charts. */
  viewTabs: ReactNode
}

const LAYOUTS: { value: Columns; label: string }[] = [
  { value: 1, label: 'One chart per row' },
  { value: 2, label: 'Two charts per row' },
  { value: 3, label: 'Three charts per row' },
]

const ALL = 'All graphs'

/** What the charts show: the dates, which charts, and how many in a row. */
export function ConfigurationPanel({ isOpen, shown, onToggleChart, columns, onColumnsChange, viewTabs }: Props) {
  const [group, setGroup] = useState<string>(ALL)
  return (
    <section className={styles.panel} aria-label="Configuration" hidden={!isOpen}>
      <div className={styles.controls}>
        <div className={styles.type}>
          <Select label="Current type" value={group} onChange={(e) => setGroup(e.target.value)}>
            {[ALL, ...CHART_GROUPS].map((name) => (
              <option key={name}>{name}</option>
            ))}
          </Select>
        </div>
        <Dates />
        <div className={styles.layout}>
          <SegmentedControl
            label="Charts per row"
            options={LAYOUTS.map((layout) => ({ ...layout, icon: <ColumnsIcon count={layout.value} /> }))}
            value={columns}
            onChange={onColumnsChange}
          />
        </div>
      </div>

      {viewTabs}

      <h2 className={styles.title}>Basic Graphs</h2>
      <ul className={styles.chips}>
        {CHARTS.filter((chart) => group === ALL || chart.group === group).map(({ id, name }) => (
          <li key={id}>
            <button
              type="button"
              className={styles.chip}
              aria-pressed={shown.includes(id)}
              onClick={() => onToggleChart(id)}
            >
              {shown.includes(id) && <CheckIcon />}
              {name}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The two days always show the dates in use. Changing one of them leaves "weeks back". */
function Dates() {
  const { roster, dates, dateChoice, setDateChoice } = useRiders()
  const sliderId = useId()
  const weeks = 'weeks' in dateChoice ? dateChoice.weeks : null
  const ofSeason = roster && isPastSeason(roster.season) ? ` of ${roster.season}` : ''
  const limits = { min: FIRST_DAY, max: isoDay() }
  return (
    <>
      {/* A start after the end moves the end along, and the other way round. */}
      <DateField
        label="Start"
        value={dates.start}
        {...limits}
        onChange={(start) => setDateChoice({ start, end: start > dates.end ? start : dates.end })}
      />
      <DateField
        label="End"
        value={dates.end}
        {...limits}
        onChange={(end) => setDateChoice({ start: end < dates.start ? end : dates.start, end })}
      />
      <SegmentedControl
        label="Choose dates by"
        options={[
          { value: 'weeks', label: 'Weeks back' },
          { value: 'range', label: 'Date range' },
        ]}
        value={weeks === null ? 'range' : 'weeks'}
        onChange={(mode) => {
          if (mode === 'range') setDateChoice(dates)
          else if (weeks === null) setDateChoice({ weeks: MAX_WEEKS })
        }}
      />
      {weeks !== null && (
        <div className={styles.weeks}>
          <label htmlFor={sliderId}>{(weeks === 1 ? 'Last week' : `Last ${weeks} weeks`) + ofSeason}</label>
          <input
            id={sliderId}
            type="range"
            min={1}
            max={MAX_WEEKS}
            value={weeks}
            onChange={(e) => setDateChoice({ weeks: Number(e.target.value) })}
          />
        </div>
      )}
    </>
  )
}
