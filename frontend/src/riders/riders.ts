import { createContext, useContext } from 'react'
import type { DateRange, TeamKey } from '../api'
import type { DateChoice } from '../lib/dates'
import type { RidersState, SortOrder } from './state'

export type Riders = Omit<RidersState, 'attempt'> & {
  dates: DateRange
  /** How `dates` were chosen: weeks back, or two days. */
  dateChoice: DateChoice
  sortOrder: SortOrder
  isPanelOpen: boolean
  pickRoster: (team: TeamKey, season: number) => void
  toggleRider: (riderId: number) => void
  setDateChoice: (choice: DateChoice) => void
  setSortOrder: (order: SortOrder) => void
  setPanelOpen: (open: boolean) => void
  retry: () => void
}

export const RidersContext = createContext<Riders | null>(null)

/** The chosen team, season, dates and riders. The same on every page. */
export function useRiders(): Riders {
  const riders = useContext(RidersContext)
  if (!riders) throw new Error('useRiders needs a RidersProvider above it')
  return riders
}
