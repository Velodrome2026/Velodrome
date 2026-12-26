import type { Ref } from 'react'
import type { Rider, RiderClass, RiderClassKey } from '../api'
import { Button } from '../components/Button'
import { IconButton } from '../components/IconButton'
import { CheckIcon, CloseIcon, PinIcon } from '../components/icons'
import { Select } from '../components/Select'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import { formatDay } from '../lib/dates'
import { useSavedItems } from '../saved/savedItems'
import { CLASSES, classText } from './classes'
import { PowerFilter } from './PowerFilter'
import { RiderMark } from './RiderMark'
import { useRiders } from './riders'
import styles from './RidersPanel.module.css'
import { SortMenu } from './SortMenu'
import { sortRiders, teamNameLabel, teamNames, type SelectedRider, type TeamName } from './state'

type Props = { onClose: () => void; closeButtonRef: Ref<HTMLButtonElement> }

/** Which riders appear in the charts and on the map: team, season, and the riders themselves. */
export function RidersPanel({ onClose, closeButtonRef }: Props) {
  const { sortOrder, setSortOrder } = useRiders()
  return (
    <aside id="riders-panel" className={styles.panel} aria-labelledby="riders-panel-title">
      <div className={styles.top}>
        <h2 id="riders-panel-title" className={styles.title}>
          Cyclists
        </h2>
        <SortMenu value={sortOrder} onChange={setSortOrder} />
        <IconButton ref={closeButtonRef} label="Close the cyclists panel" onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </div>
      <RosterMenus />
      <PowerFilter />
      <RiderList />
    </aside>
  )
}

function RosterMenus() {
  const { teams, roster, pickRoster, classFilter, setClassFilter } = useRiders()
  const team = teams?.find((t) => t.team === roster?.team)
  if (!teams || !roster || !team) return null

  const names = teams.flatMap(teamNames)
  const chosen = names.findIndex((n) => n.team === roster.team && n.seasons.includes(roster.season))
  const options = (wanted: (name: TeamName) => boolean) =>
    names.map((name, i) => wanted(name) && <option key={i} value={i}>{teamNameLabel(name)}</option>)

  function pickTeam({ team, seasons }: TeamName) {
    // Stay on the season when the team has it under this name.
    pickRoster(team, roster && seasons.includes(roster.season) ? roster.season : seasons[0])
  }

  return (
    <div className={styles.menus}>
      <Select label="Team" value={chosen} onChange={(e) => pickTeam(names[Number(e.target.value)])}>
        {options((n) => n.isCurrent)}
        <optgroup label="Main team, earlier names">{options((n) => !n.isCurrent && n.team === 'main')}</optgroup>
        <optgroup label="Development team, earlier names">
          {options((n) => !n.isCurrent && n.team === 'development')}
        </optgroup>
      </Select>
      <Select label="Season" value={roster.season} onChange={(e) => pickRoster(roster.team, Number(e.target.value))}>
        {team.seasons.map(({ season }) => (
          <option key={season}>{season}</option>
        ))}
      </Select>
      <Select
        label="Class"
        value={classFilter ?? ''}
        onChange={(e) => setClassFilter((e.target.value || null) as RiderClassKey | null)}
      >
        <option value="">No class filter</option>
        {Object.entries(CLASSES).map(([key, { label }]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </Select>
    </div>
  )
}

function RiderList() {
  const { teams, roster, riders, selected, error, retry, sortOrder, dates, toggleRider, clearSelection } = useRiders()
  const { classes, classesDates, classFilter, filter } = useRiders()
  const { pins } = useSavedItems()
  if (error) return <ErrorState onRetry={retry}>{error}</ErrorState>
  if (teams && !roster) return <EmptyState title="No teams were found" />
  if (!riders) return <LoadingState />
  if (riders.length === 0) return <EmptyState title="No riders on this roster" />
  const found = filter.applied?.result.rider_ids ?? []
  const sorted = sortRiders(riders, sortOrder, selected, pins.items ?? [], found)
  const firstOther = found.length > 0 ? sorted.find((r) => !found.includes(r.rider_id)) : undefined
  const range = `from ${formatDay(dates.start)} to ${formatDay(dates.end)}`
  const classOf = (rider: Rider) => classes?.find((c) => c.rider_id === rider.rider_id)
  // Without the classes nobody can be greyed.
  const isOutside = (rider: Rider) => !!classes && !!classFilter && classOf(rider)?.rider_class !== classFilter
  return (
    <>
      <div className={styles.counts}>
        <span>{riders.length === 1 ? '1 rider' : `${riders.length} riders`}</span>
        <span className={styles.selectedCount}>
          <strong>{selected.length}</strong> selected
        </span>
        <Button
          aria-label="Clear selected riders"
          // Not `disabled`: the button that was just clicked keeps the keyboard focus.
          aria-disabled={selected.length === 0 || undefined}
          onClick={() => {
            if (selected.length > 0) clearSelection()
          }}
        >
          Clear
        </Button>
      </div>
      <div className={styles.problems}>
        <PinProblem />
        <ClassesProblem />
      </div>
      {/* Not while new dates load: the classes are still those of the dates before. */}
      {classFilter && classesDates === dates && riders.every(isOutside) && (
        <p className={styles.noMatch} role="status">
          No {CLASSES[classFilter].label.toLowerCase()} {range}.
        </p>
      )}
      <ul className={styles.list}>
        {sorted.map((rider) => (
          <li key={rider.rider_id} className={styles.row} data-first-other={rider === firstOther || undefined}>
            {pins.items && (
              <PinButton
                name={rider.name}
                isPinned={pins.items.includes(rider.rider_id)}
                onToggle={() => pins.togglePin(rider.rider_id)}
              />
            )}
            <RiderButton
              rider={rider}
              selection={selected.find((s) => s.riderId === rider.rider_id)}
              riderClass={classOf(rider)}
              isOutside={isOutside(rider)}
              noDataHint={`no rides ${range}`}
              onToggle={() => toggleRider(rider.rider_id)}
            />
          </li>
        ))}
      </ul>
    </>
  )
}

/** Why pins are missing, or why changes were undone. The list itself still works. */
function PinProblem() {
  const { riders } = useRiders()
  const { pins } = useSavedItems()
  if (pins.error) {
    return (
      <div className={styles.problem} role="alert">
        <p>Pinned riders could not be loaded. {pins.error}</p>
        <Button onClick={pins.retryLoad}>Try again</Button>
      </div>
    )
  }
  // Only for riders on this roster: elsewhere the message would be about someone who isn't in the list.
  const problems = pins.saveErrors.flatMap((error) => {
    const rider = riders?.find((r) => r.rider_id === error.riderId)
    return rider ? [{ ...error, name: rider.name }] : []
  })
  if (problems.length === 0) return null
  return (
    <div className={styles.problem} role="alert">
      {problems.map(({ riderId, name, wasPinned, message }) => (
        <p key={riderId}>
          {name} could not be {wasPinned ? 'unpinned' : 'pinned'}. {message}
        </p>
      ))}
    </div>
  )
}

function ClassesProblem() {
  const { classesError, retryClasses } = useRiders()
  if (!classesError) return null
  return (
    <div className={styles.problem} role="alert">
      <p>Rider classes could not be loaded. {classesError}</p>
      <Button onClick={retryClasses}>Try again</Button>
    </div>
  )
}

type PinButtonProps = { name: string; isPinned: boolean; onToggle: () => void }

function PinButton({ name, isPinned, onToggle }: PinButtonProps) {
  return (
    <button
      type="button"
      className={styles.pin}
      // The name stays the same; aria-pressed says whether the rider is pinned.
      aria-label={`Pin ${name}`}
      aria-pressed={isPinned}
      title={isPinned ? 'Unpin' : 'Pin to the top'}
      // The first click moves the row, so the second click of a double click would land on another rider's pin.
      onClick={(e) => {
        if (e.detail < 2) onToggle()
      }}
    >
      <PinIcon />
    </button>
  )
}

type RiderButtonProps = {
  rider: Rider
  /** undefined: not selected. */
  selection: SelectedRider | undefined
  /** undefined: not loaded. */
  riderClass: RiderClass | undefined
  /** Greyed, because the class menu shows another class. */
  isOutside: boolean
  noDataHint: string
  onToggle: () => void
}

/** A rider without data can be selected: the dates may change next. A greyed one can only be removed. */
function RiderButton({ rider, selection, riderClass, isOutside, noDataHint, onToggle }: RiderButtonProps) {
  // While new dates load, the class can be newer than `has_rides`: never show both.
  const key = rider.has_rides ? riderClass?.rider_class : null
  const hint = rider.has_rides ? key && classText(key, riderClass?.strengths ?? []) : noDataHint
  const isLocked = isOutside && !selection
  return (
    <button
      type="button"
      className={styles.rider}
      aria-pressed={selection !== undefined}
      // Not `disabled`: the reason stays readable, and the keyboard focus isn't lost.
      aria-disabled={isLocked || undefined}
      data-no-data={!rider.has_rides || undefined}
      // The name too: a long one is cut off. Screen readers get the class from here.
      title={hint ? `${rider.name}: ${hint}` : rider.name}
      onClick={() => {
        if (!isLocked) onToggle()
      }}
    >
      {selection && <RiderMark color={selection.color} shape={selection.shape} />}
      {key && (
        <span className={styles.badge} data-class={key} aria-hidden="true">
          {CLASSES[key].letter}
        </span>
      )}
      <span className={styles.riderName}>{rider.name}</span>
      {!rider.has_rides && <span className={styles.noData}>No data</span>}
      {selection && <CheckIcon />}
    </button>
  )
}
