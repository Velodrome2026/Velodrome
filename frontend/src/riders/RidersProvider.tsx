import { useEffect, useMemo, useReducer, useState, type ReactNode } from 'react'
import { getPowerFilter, getRiderClasses, getRiders, getTeams, type RiderClassKey, type TeamKey } from '../api'
import { isDateChoice, MAX_WEEKS, moveToSeason, rangeOf, type DateChoice } from '../lib/dates'
import { load } from '../lib/load'
import { useStored } from '../lib/useStored'
import { RidersContext } from './riders'
import { INITIAL_STATE, ridersReducer, type SortOrder } from './state'

const DEFAULT_DATES: DateChoice = { weeks: MAX_WEEKS }

/** Loads teams and rosters, and holds what is chosen. It sits above the pages, so switching pages keeps the choice. */
export function RidersProvider({ children }: { children: ReactNode }) {
  const [{ attempt, classesAttempt, ...state }, dispatch] = useReducer(ridersReducer, INITIAL_STATE)
  const [dateChoice, setDateChoice] = useStored('velodrome.dates', DEFAULT_DATES, isDateChoice)
  const team = state.roster?.team
  const season = state.roster?.season
  const dates = useMemo(() => rangeOf(dateChoice, season), [dateChoice, season])
  const [sortOrder, setSortOrder] = useState<SortOrder>('name-asc')
  const [classFilter, setClassFilter] = useState<RiderClassKey | null>(null)
  const [isPanelOpen, setPanelOpen] = useState(true)

  const hasTeams = state.teams !== null
  useEffect(() => {
    if (hasTeams) return
    return load(getTeams, (teams) => dispatch({ type: 'teamsLoaded', teams }), loadFailed)
  }, [hasTeams, attempt])

  // A new choice cancels the request before it, so a slow old roster can't replace the new one.
  useEffect(() => {
    if (team === undefined || season === undefined) return
    return load(
      (signal) => getRiders(team, season, dates, signal),
      (riders) => dispatch({ type: 'ridersLoaded', riders }),
      loadFailed,
    )
  }, [team, season, dates, attempt])

  // On their own: the list doesn't wait for the classes, and works without them.
  useEffect(() => {
    if (team === undefined || season === undefined) return
    return load(
      (signal) => getRiderClasses(team, season, dates, signal),
      (classes) => dispatch({ type: 'classesLoaded', classes, dates }),
      (message) => dispatch({ type: 'classesFailed', message }),
    )
  }, [team, season, dates, attempt, classesAttempt])

  // A new filter, a reset or another roster cancels the filter that is still loading.
  const choice = state.filter.request
  useEffect(() => {
    if (!choice || team === undefined || season === undefined) return
    return load(
      (signal) => getPowerFilter(team, season, choice, signal),
      (result) => dispatch({ type: 'filterLoaded', choice, result }),
      (message) => dispatch({ type: 'filterFailed', message }),
    )
  }, [team, season, choice])

  function loadFailed(message: string) {
    dispatch({ type: 'loadFailed', message })
  }

  /** The season decides the year of the dates. Weeks back follow it by themselves (`rangeOf`). */
  function pickRoster(newTeam: TeamKey, newSeason: number) {
    if (newSeason !== season && !('weeks' in dateChoice)) setDateChoice(moveToSeason(dateChoice, newSeason))
    dispatch({ type: 'rosterPicked', team: newTeam, season: newSeason })
  }

  return (
    <RidersContext
      value={{
        ...state,
        dates,
        dateChoice,
        sortOrder,
        classFilter,
        isPanelOpen,
        pickRoster,
        toggleRider: (riderId) => dispatch({ type: 'riderToggled', riderId }),
        clearSelection: () => dispatch({ type: 'selectionCleared' }),
        // A copy, so that asking for the same again is a new request.
        filterByPower: (choice) => dispatch({ type: 'filterRequested', choice: { ...choice } }),
        resetFilter: () => dispatch({ type: 'filterReset' }),
        setDateChoice,
        setSortOrder,
        setClassFilter,
        setPanelOpen,
        retry: () => dispatch({ type: 'retried' }),
        retryClasses: () => dispatch({ type: 'classesRetried' }),
      }}
    >
      {children}
    </RidersContext>
  )
}
