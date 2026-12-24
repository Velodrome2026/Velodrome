import type { DateRange, Rider, RiderClass, Team, TeamKey } from '../api'

/**
 * `color` is the rider's colour number, 0 to 7: --rider-color-1 to -8. Riders who share a colour differ in `shape`,
 * 0 to 3 (shapes.ts). Both stay while the rider is selected.
 */
export type SelectedRider = { riderId: number; color: number; shape: number }

export type RidersState = {
  /** null: not loaded yet. */
  teams: Team[] | null
  roster: { team: TeamKey; season: number } | null
  /** Who is on the roster, by name. null: not loaded yet. */
  riders: Rider[] | null
  /** In the order they were selected. */
  selected: SelectedRider[]
  error: string | null
  /** What kind of rider each one is. null: not loaded; the list works without them. */
  classes: RiderClass[] | null
  /** The dates `classes` belong to. After new dates are chosen, the old classes stay until the answer arrives. */
  classesDates: DateRange | null
  classesError: string | null
  /** Goes up with every "Try again". */
  attempt: number
  /** The same, for the classes alone. */
  classesAttempt: number
}

export type RidersAction =
  | { type: 'teamsLoaded'; teams: Team[] }
  | { type: 'rosterPicked'; team: TeamKey; season: number }
  | { type: 'ridersLoaded'; riders: Rider[] }
  | { type: 'loadFailed'; message: string }
  | { type: 'classesLoaded'; classes: RiderClass[]; dates: DateRange }
  | { type: 'classesFailed'; message: string }
  | { type: 'retried' }
  | { type: 'classesRetried' }
  | { type: 'riderToggled'; riderId: number }

export const INITIAL_STATE: RidersState = {
  teams: null,
  roster: null,
  riders: null,
  selected: [],
  error: null,
  classes: null,
  classesDates: null,
  classesError: null,
  attempt: 0,
  classesAttempt: 0,
}

export const RIDER_COLORS = 8
export const RIDER_SHAPES = 4
const DEFAULT_RIDERS = 3

export function ridersReducer(state: RidersState, action: RidersAction): RidersState {
  switch (action.type) {
    case 'teamsLoaded': {
      // The main team comes first, and each team's newest season first.
      const team = action.teams.find((t) => t.seasons.length > 0)
      return {
        ...state,
        teams: action.teams,
        roster: team ? { team: team.team, season: team.seasons[0].season } : null,
        error: null,
      }
    }
    case 'rosterPicked':
      if (state.roster?.team === action.team && state.roster.season === action.season) return state
      return {
        ...state,
        roster: { team: action.team, season: action.season },
        riders: null,
        error: null,
        classes: null,
        classesDates: null,
        classesError: null,
      }
    case 'ridersLoaded':
      return { ...state, riders: action.riders, selected: selectionOn(action.riders, state), error: null }
    case 'loadFailed':
      return { ...state, error: action.message }
    case 'classesLoaded':
      return { ...state, classes: action.classes, classesDates: action.dates, classesError: null }
    case 'classesFailed':
      return { ...state, classes: null, classesDates: null, classesError: action.message }
    case 'retried':
      return { ...state, error: null, classesError: null, attempt: state.attempt + 1 }
    case 'classesRetried':
      return { ...state, classesError: null, classesAttempt: state.classesAttempt + 1 }
    case 'riderToggled':
      return { ...state, selected: toggle(state.selected, action.riderId) }
  }
}

/** Keeps the selected riders who are on the roster. When a new roster has none of them, selects its first three. */
function selectionOn(riders: Rider[], { selected, riders: previous }: RidersState): SelectedRider[] {
  const kept = selected.filter((s) => riders.some((r) => r.rider_id === s.riderId))
  const isNewRoster = previous === null
  if (kept.length > 0 || !isNewRoster) return kept
  // Riders with rides first, so the charts don't open empty.
  const candidates = [...riders.filter((r) => r.has_rides), ...riders.filter((r) => !r.has_rides)]
  return candidates.slice(0, DEFAULT_RIDERS).map((r, color) => ({ riderId: r.rider_id, color, shape: 0 }))
}

function toggle(selected: SelectedRider[], riderId: number): SelectedRider[] {
  if (selected.some((s) => s.riderId === riderId)) return selected.filter((s) => s.riderId !== riderId)
  return [...selected, { riderId, ...freeLook(selected) }]
}

/** The first free colour. With more riders than colours, colours repeat evenly, each time with another shape. */
function freeLook(selected: SelectedRider[]): { color: number; shape: number } {
  const leastUsed = (count: number, uses: (i: number) => number) => {
    const all = Array.from({ length: count }, (_, i) => uses(i))
    return all.indexOf(Math.min(...all))
  }
  const color = leastUsed(RIDER_COLORS, (c) => selected.filter((s) => s.color === c).length)
  const shape = leastUsed(RIDER_SHAPES, (n) => selected.filter((s) => s.color === color && s.shape === n).length)
  return { color, shape }
}

// --- Order of the list

export type SortOrder = 'selected' | 'name-asc' | 'name-desc'

/** Pinned riders come first; the order applies to them and to the others separately. */
export function sortRiders(
  riders: Rider[],
  order: SortOrder,
  selected: SelectedRider[],
  pinned: readonly number[],
): Rider[] {
  const sorted = sortByOrder(riders, order, selected)
  const isPinned = (rider: Rider) => pinned.includes(rider.rider_id)
  return [...sorted.filter(isPinned), ...sorted.filter((r) => !isPinned(r))]
}

function sortByOrder(riders: Rider[], order: SortOrder, selected: SelectedRider[]): Rider[] {
  const byName = riders.toSorted((a, b) => a.name.localeCompare(b.name))
  if (order === 'name-asc') return byName
  if (order === 'name-desc') return byName.reverse()
  const isSelected = (rider: Rider) => selected.some((s) => s.riderId === rider.rider_id)
  return [...byName.filter(isSelected), ...byName.filter((r) => !isSelected(r))]
}

// --- The team menu

/** A name a team had, with the seasons it had it, newest first. */
export type TeamName = { team: TeamKey; name: string; seasons: number[]; isCurrent: boolean }

/** A team's current name, then its earlier ones. */
export function teamNames({ team, seasons }: Team): TeamName[] {
  const names: TeamName[] = []
  for (const { season, name } of seasons) {
    const last = names.at(-1)
    if (last?.name === name) last.seasons.push(season)
    else names.push({ team, name, seasons: [season], isCurrent: names.length === 0 })
  }
  return names
}

/** "Israel - Premier Tech (2022-2024)". The current name has no years. */
export function teamNameLabel({ name, seasons, isCurrent }: TeamName): string {
  if (isCurrent) return name
  const newest = seasons[0]
  const oldest = seasons[seasons.length - 1]
  return `${name} (${oldest === newest ? newest : `${oldest}-${newest}`})`
}
