import { useEffect, useReducer, useState, type ReactNode } from 'react'
import { getRiders, getTeams } from '../api'
import { lastWeeks } from '../lib/dates'
import { RidersContext } from './riders'
import { INITIAL_STATE, ridersReducer, type SortOrder } from './state'

const DEFAULT_WEEKS = 12

/** Loads teams and rosters, and holds what is chosen. It sits above the pages, so switching pages keeps the choice. */
export function RidersProvider({ children }: { children: ReactNode }) {
  const [{ attempt, ...state }, dispatch] = useReducer(ridersReducer, INITIAL_STATE)
  const [dates] = useState(() => lastWeeks(DEFAULT_WEEKS)) // #34 lets the user change them
  const [sortOrder, setSortOrder] = useState<SortOrder>('name-asc')
  const [isPanelOpen, setPanelOpen] = useState(true)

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
        sortOrder,
        isPanelOpen,
        pickRoster: (team, season) => dispatch({ type: 'rosterPicked', team, season }),
        toggleRider: (riderId) => dispatch({ type: 'riderToggled', riderId }),
        setSortOrder,
        setPanelOpen,
        retry: () => dispatch({ type: 'retried' }),
      }}
    >
      {children}
    </RidersContext>
  )
}
