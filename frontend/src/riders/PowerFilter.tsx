import { useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { PowerChoice } from '../api'
import { Button } from '../components/Button'
import { ChevronDownIcon } from '../components/icons'
import { SegmentedControl } from '../components/SegmentedControl'
import { Select } from '../components/Select'
import { formatDay, isPastSeason } from '../lib/dates'
import { PERCENTILES, POWER_DURATIONS } from '../lib/power'
import styles from './PowerFilter.module.css'
import { useRiders } from './riders'
import type { AppliedFilter } from './state'

const DEFAULT_CHOICE: PowerChoice = { duration: '5min', unit: 'W/kg', percentile: '50', months: '3' }

const PERIODS: { value: PowerChoice['months']; label: string }[] = [
  { value: '3', label: 'Last 3 months' },
  { value: '6', label: 'Last 6 months' },
  { value: '12', label: 'Last 12 months' },
]

/** Finds the riders whose best power is above a benchmark level: they move to the top and are selected. */
export function PowerFilter() {
  const { roster, riders, filter, filterByPower, resetFilter } = useRiders()
  const [isOpen, setOpen] = useState(false)
  const [choice, setChoice] = useState(filter.request ?? filter.applied?.choice ?? DEFAULT_CHOICE)
  const formId = useId()
  const toggle = useRef<HTMLButtonElement>(null)
  const { request, error, applied } = filter
  const isLoading = request !== null && error === null
  if (!roster) return null

  // The API decides the period. This says in advance how it counts, and the result shows the days it used.
  // Keep it short: a label that wraps covers the select's value.
  const periodEnd = isPastSeason(roster.season) ? `31/12/${roster.season}` : 'today'
  const change = (part: Partial<PowerChoice>) => setChoice({ ...choice, ...part })

  /** For the buttons that disappear when clicked: the keyboard focus moves to the button that opens the filter. */
  function runAndMoveFocus(action: () => void) {
    flushSync(action)
    toggle.current?.focus()
  }

  return (
    <div className={styles.filter} role="group" aria-label="Filter by power">
      <button
        ref={toggle}
        type="button"
        className={styles.toggle}
        aria-expanded={isOpen}
        aria-controls={formId}
        onClick={() => setOpen(!isOpen)}
      >
        Filter by power
        <ChevronDownIcon />
      </button>
      <form
        id={formId}
        className={styles.form}
        hidden={!isOpen}
        onSubmit={(e) => {
          e.preventDefault()
          filterByPower(choice)
        }}
      >
        <div className={styles.pair}>
          <Select
            label="Duration"
            value={choice.duration}
            onChange={(e) => change({ duration: e.target.value as PowerChoice['duration'] })}
          >
            {POWER_DURATIONS.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </Select>
          <Select
            label="Percentile"
            value={choice.percentile}
            onChange={(e) => change({ percentile: e.target.value as PowerChoice['percentile'] })}
          >
            {PERCENTILES.map((p) => <option key={p} value={p}>{p}th</option>)}
          </Select>
        </div>
        <Select
          label={`Period to ${periodEnd}`}
          value={choice.months}
          onChange={(e) => change({ months: e.target.value as PowerChoice['months'] })}
        >
          {PERIODS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </Select>
        <div className={styles.actions}>
          <SegmentedControl
            label="Power unit"
            options={[{ value: 'W/kg', label: 'W/kg' }, { value: 'W', label: 'W' }]}
            value={choice.unit}
            onChange={(unit) => change({ unit })}
          />
          <Button type="submit" disabled={riders === null}>
            Filter
          </Button>
        </div>
      </form>
      {error !== null && request && (
        <div className={styles.error} role="alert">
          <p>The filter could not be applied. {error}</p>
          <Button onClick={() => runAndMoveFocus(() => filterByPower(request))}>Try again</Button>
        </div>
      )}
      {/* Always here, so that screen readers read what appears in it. */}
      <div role="status">
        {isLoading && <p className={styles.result}>Filtering...</p>}
        {!isLoading && applied && <Result applied={applied} />}
      </div>
      {applied && <Button onClick={() => runAndMoveFocus(resetFilter)}>Reset filter</Button>}
    </div>
  )
}

function Result({ applied: { choice, result } }: { applied: AppliedFilter }) {
  const { riders } = useRiders()
  const count = result.rider_ids.length
  const duration = POWER_DURATIONS.find(([value]) => value === choice.duration)![1]
  return (
    <div className={styles.result}>
      <p>
        <strong>{count === 0 ? 'No riders found' : `${count} of ${riders?.length ?? 0} riders found`}</strong>
      </p>
      <p>
        Best {duration} above {result.threshold.toLocaleString('en-US')} {choice.unit}, the {choice.percentile}th percentile
      </p>
      <p>
        {formatDay(result.start_date)} to {formatDay(result.end_date)}
      </p>
      {count === 0 && <p>The list and the selected riders are as before the filter.</p>}
    </div>
  )
}
