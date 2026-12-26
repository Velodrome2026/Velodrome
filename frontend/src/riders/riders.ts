import { createContext, useContext, useMemo } from 'react'
import type { DateRange, PowerChoice, RiderClassKey, TeamKey } from '../api'
import type { DateChoice } from '../lib/dates'
import type { RidersState, SelectedRider, SortOrder } from './state'

export type Riders = Omit<RidersState, 'attempt' | 'classesAttempt'> & {
  dates: DateRange
  /** How `dates` were chosen: weeks back, or two days. */
  dateChoice: DateChoice
  sortOrder: SortOrder
  /** Riders of other classes are greyed. null: no filter. */
  classFilter: RiderClassKey | null
  isPanelOpen: boolean
  pickRoster: (team: TeamKey, season: number) => void
  toggleRider: (riderId: number) => void
  /** Deselects everyone, also riders greyed by the class filter. */
  clearSelection: () => void
  filterByPower: (choice: PowerChoice) => void
  resetFilter: () => void
  setDateChoice: (choice: DateChoice) => void
  setSortOrder: (order: SortOrder) => void
  setClassFilter: (riderClass: RiderClassKey | null) => void
  setPanelOpen: (open: boolean) => void
  retry: () => void
  /** Asks for the classes again, and leaves the list as it is. */
  retryClasses: () => void
}

/** A selected rider as the charts show them. */
export type ChartRider = SelectedRider & { name: string }

export const RidersContext = createContext<Riders | null>(null)

/** The chosen team, season, dates and riders. The same on every page. */
export function useRiders(): Riders {
  const riders = useContext(RidersContext)
  if (!riders) throw new Error('useRiders needs a RidersProvider above it')
  return riders
}

/** The selected riders with their names, in the order they were selected. Empty while the roster loads. */
export function useChartRiders(): ChartRider[] {
  const { riders, selected } = useRiders()
  return useMemo(
    () =>
      selected.flatMap((s) => {
        const rider = riders?.find((r) => r.rider_id === s.riderId)
        return rider ? [{ ...s, name: rider.short_name }] : []
      }),
    [riders, selected],
  )
}
