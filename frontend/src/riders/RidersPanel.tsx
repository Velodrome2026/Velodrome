import type { CSSProperties, Ref } from 'react'
import type { Rider } from '../api'
import { IconButton } from '../components/IconButton'
import { CheckIcon, CloseIcon } from '../components/icons'
import { Select } from '../components/Select'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import { formatDay } from '../lib/dates'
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
  const { teams, roster, riders, selected, error, retry, sortOrder, dates, toggleRider } = useRiders()
  if (error) return <ErrorState onRetry={retry}>{error}</ErrorState>
  if (teams && !roster) return <EmptyState title="No teams were found" />
  if (!riders) return <LoadingState />
  if (riders.length === 0) return <EmptyState title="No riders on this roster" />
  const noDataHint = `No rides from ${formatDay(dates.start)} to ${formatDay(dates.end)}`
  return (
    <>
      <div className={styles.counts}>
        <span>{riders.length === 1 ? '1 rider' : `${riders.length} riders`}</span>
        <span>
          <strong>{selected.length}</strong> selected
        </span>
      </div>
      <ul className={styles.list}>
        {sortRiders(riders, sortOrder, selected).map((rider) => (
          <li key={rider.rider_id}>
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
      title={rider.has_rides ? undefined : noDataHint}
      onClick={onToggle}
    >
      {selection && (
        <span
          className={styles.color}
          style={{ '--rider-color': `var(--rider-color-${selection.color + 1})` } as CSSProperties}
        />
      )}
      <span className={styles.riderName}>{rider.name}</span>
      {!rider.has_rides && <span className={styles.noData}>No data</span>}
      {selection && <CheckIcon />}
    </button>
  )
}
