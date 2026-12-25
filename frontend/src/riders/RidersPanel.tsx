import type { Ref } from 'react'
import type { Rider } from '../api'
import { Button } from '../components/Button'
import { IconButton } from '../components/IconButton'
import { CheckIcon, CloseIcon, PinIcon } from '../components/icons'
import { Select } from '../components/Select'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import { formatDay } from '../lib/dates'
import { useSavedItems } from '../saved/savedItems'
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
  const { teams, roster, pickRoster } = useRiders()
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
    </div>
  )
}

function RiderList() {
  const { teams, roster, riders, selected, filter, error, retry, sortOrder, dates, toggleRider } = useRiders()
  const { pins } = useSavedItems()
  if (error) return <ErrorState onRetry={retry}>{error}</ErrorState>
  if (teams && !roster) return <EmptyState title="No teams were found" />
  if (!riders) return <LoadingState />
  if (riders.length === 0) return <EmptyState title="No riders on this roster" />
  const noDataHint = `no rides from ${formatDay(dates.start)} to ${formatDay(dates.end)}`
  const found = filter.applied?.result.rider_ids ?? []
  const sorted = sortRiders(riders, sortOrder, selected, pins.items ?? [], found)
  const firstOther = found.length > 0 ? sorted.find((r) => !found.includes(r.rider_id)) : undefined
  return (
    <>
      <div className={styles.counts}>
        <span>{riders.length === 1 ? '1 rider' : `${riders.length} riders`}</span>
        <span>
          <strong>{selected.length}</strong> selected
        </span>
      </div>
      <PinProblem />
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
              noDataHint={noDataHint}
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
  noDataHint: string
  onToggle: () => void
}

/** A rider without data can still be selected: the dates may change next. */
function RiderButton({ rider, selection, noDataHint, onToggle }: RiderButtonProps) {
  return (
    <button
      type="button"
      className={styles.rider}
      aria-pressed={selection !== undefined}
      data-no-data={!rider.has_rides || undefined}
      // The name too: a long one is cut off.
      title={rider.has_rides ? rider.name : `${rider.name}: ${noDataHint}`}
      onClick={onToggle}
    >
      {selection && <RiderMark color={selection.color} shape={selection.shape} />}
      <span className={styles.riderName}>{rider.name}</span>
      {!rider.has_rides && <span className={styles.noData}>No data</span>}
      {selection && <CheckIcon />}
    </button>
  )
}
