import { useEffect, useMemo, useReducer, useState, type ReactNode } from 'react'
import { getRiders, getTeams } from '../api'
import { isDateChoice, MAX_WEEKS, rangeOf, type DateChoice } from '../lib/dates'
import { useStored } from '../lib/useStored'
import { RidersContext } from './riders'
import { INITIAL_STATE, ridersReducer, type SortOrder } from './state'
import { usePins } from './usePins'

const DEFAULT_DATES: DateChoice = { weeks: MAX_WEEKS }

/** Loads teams and rosters, and holds what is chosen. It sits above the pages, so switching pages keeps the choice. */
export function RidersProvider({ children }: { children: ReactNode }) {
  const [{ attempt, ...state }, dispatch] = useReducer(ridersReducer, INITIAL_STATE)
  const [dateChoice, setDateChoice] = useStored('velodrome.dates', DEFAULT_DATES, isDateChoice)
  const dates = useMemo(() => rangeOf(dateChoice), [dateChoice])
  const [sortOrder, setSortOrder] = useState<SortOrder>('name-asc')
  const [isPanelOpen, setPanelOpen] = useState(true)
  const pins = usePins()

  const hasTeams = state.teams !== null
  useEffect(() => {
    if (hasTeams) return
    return load(getTeams, (teams) => dispatch({ type: 'teamsLoaded', teams }))
  }, [hasTeams, attempt])

  // A new choice cancels the request before it, so a slow old roster can't replace the new one.
  const team = state.roster?.team
  const season = state.roster?.season
  useEffect(() => {
    if (team === undefined || season === undefined) return
    return load(
      (signal) => getRiders(team, season, dates, signal),
      (riders) => dispatch({ type: 'ridersLoaded', riders }),
    )
  }, [team, season, dates, attempt])

  /** Returns the function that cancels the request. */
  function load<T>(request: (signal: AbortSignal) => Promise<T>, onLoaded: (data: T) => void) {
    const controller = new AbortController()
    request(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) onLoaded(data)
      },
      (error: Error) => {
        if (!controller.signal.aborted) dispatch({ type: 'loadFailed', message: error.message })
      },
    )
    return () => controller.abort()
  }

  return (
    <RidersContext
      value={{
        ...state,
        dates,
        dateChoice,
        sortOrder,
        isPanelOpen,
        pins,
        pickRoster: (team, season) => dispatch({ type: 'rosterPicked', team, season }),
        toggleRider: (riderId) => dispatch({ type: 'riderToggled', riderId }),
        setDateChoice,
        setSortOrder,
        setPanelOpen,
        retry: () => dispatch({ type: 'retried' }),
      }}
    >
      {children}
    </RidersContext>
  )
}
