import { useId, useState, type ReactNode } from 'react'
import { Button } from '../../components/Button'
import { DateField } from '../../components/DateField'
import { CheckIcon, ColumnsIcon, PlusIcon } from '../../components/icons'
import { SegmentedControl } from '../../components/SegmentedControl'
import { Select } from '../../components/Select'
import { ErrorState } from '../../components/States'
import { FIRST_DAY, formatDay, isoDay, isPastSeason, MAX_WEEKS } from '../../lib/dates'
import { useRiders } from '../../riders/riders'
import { useSavedItems } from '../../saved/savedItems'
import { CHART_GROUPS, CHARTS, graphKey, isAvailable, type Columns, type ShownId } from './charts'
import styles from './ConfigurationPanel.module.css'

type Props = {
  isOpen: boolean
  shown: ShownId[]
  /** These have no chip. */
  unticked: ShownId[]
  onToggleChart: (id: ShownId) => void
  /** Opens the window for a new graph. */
  onNewGraph: () => void
  /** Opens the drawer with all graphs. */
  onManageGraphs: () => void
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
export function ConfigurationPanel({
  isOpen,
  shown,
  unticked,
  onToggleChart,
  onNewGraph,
  onManageGraphs,
  columns,
  onColumnsChange,
  viewTabs,
}: Props) {
  const [group, setGroup] = useState<string>(ALL)
  const { graphs } = useSavedItems()
  const chip = (id: ShownId, name: string, isOff = false) => (
    <button
      type="button"
      className={styles.chip}
      aria-pressed={shown.includes(id)}
      // Not `disabled`: the keyboard must still reach it, to hear why.
      aria-disabled={isOff || undefined}
      onClick={() => !isOff && onToggleChart(id)}
    >
      {shown.includes(id) && <CheckIcon />}
      {name}
    </button>
  )
  const inMenu = CHARTS.filter(({ id }) => !unticked.includes(id))
  const ofGroup = inMenu.filter((chart) => group === ALL || chart.group === group)
  const ownInMenu = graphs.items?.filter((graph) => !unticked.includes(graphKey(graph.graph_id))) ?? []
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

      <div className={styles.heading}>
        <h2 className={styles.title}>Basic Graphs</h2>
        <div className={styles.actions}>
          <Button onClick={onManageGraphs}>Manage graphs</Button>
          {/* Without the list of graphs, a new one couldn't be added to it. */}
          <Button icon={<PlusIcon />} disabled={!graphs.items} onClick={onNewGraph}>
            New graph
          </Button>
        </div>
      </div>
      {ofGroup.length === 0 && (
        <p className={styles.empty}>
          {inMenu.length === 0
            ? 'No basic graphs are ticked. Tick them in "Manage graphs" to choose them here.'
            : `No graphs of the type ${group} are ticked. Tick them in "Manage graphs" to choose them here.`}
        </p>
      )}
      <ul className={styles.chips}>
        {ofGroup.map(({ id, name }) => (
          <li key={id}>
            {isAvailable(id) ? (
              chip(id, name)
            ) : (
              // One that is already on, from the browser's storage or a view, can still be switched off.
              chip(id, `${name} · Not available yet`, !shown.includes(id))
            )}
          </li>
        ))}
      </ul>

      <h2 className={styles.title}>My Graphs</h2>
      {graphs.error !== null && <ErrorState onRetry={graphs.retryLoad}>{graphs.error}</ErrorState>}
      {graphs.items && graphs.items.length > 0 && ownInMenu.length === 0 && (
        <p className={styles.empty}>None of your graphs are ticked. Tick them in "Manage graphs" to choose them here.</p>
      )}
      {graphs.items && (
        <div className={styles.chips}>
          {ownInMenu.length > 0 && (
            <ul className={styles.ownGraphs} aria-label="My Graphs">
              {ownInMenu.map((graph) => (
                <li key={graph.graph_id} title={graph.name}>
                  {chip(graphKey(graph.graph_id), graph.name)}
                </li>
              ))}
            </ul>
          )}
          <button type="button" className={styles.chip} onClick={onNewGraph}>
            + New graph
          </button>
        </div>
      )}
    </section>
  )
}

/** The switch decides how the dates are chosen, and only that way's controls are shown. Both show the dates in use. */
function Dates() {
  const { roster, dates, dateChoice, setDateChoice } = useRiders()
  const id = useId()
  const weeks = 'weeks' in dateChoice ? dateChoice.weeks : null
  const ofSeason = roster && isPastSeason(roster.season) ? ` of ${roster.season}` : ''
  const limits = { min: FIRST_DAY, max: isoDay() }
  return (
    <>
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
      {weeks === null ? (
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
        </>
      ) : (
        <div className={styles.weeks}>
          <input
            id={id}
            type="range"
            min={1}
            max={MAX_WEEKS}
            value={weeks}
            aria-describedby={`${id}-dates`}
            onChange={(e) => setDateChoice({ weeks: Number(e.target.value) })}
          />
          <p className={styles.weeksText}>
            <label htmlFor={id}>{(weeks === 1 ? 'Last week' : `Last ${weeks} weeks`) + ofSeason}</label>
            {' · '}
            <span id={`${id}-dates`}>
              {formatDay(dates.start)} – {formatDay(dates.end)}
            </span>
          </p>
        </div>
      )}
    </>
  )
}
