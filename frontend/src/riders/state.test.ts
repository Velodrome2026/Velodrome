import { expect, test } from 'vitest'
import type { Rider } from '../api'
import { rider, TEAMS } from '../test/fakeApi'
import {
  INITIAL_STATE,
  RIDER_COLORS,
  ridersReducer,
  sortRiders,
  teamNameLabel,
  teamNames,
  type RidersAction,
  type RidersState,
} from './state'

const run = (state: RidersState, ...actions: RidersAction[]) => actions.reduce(ridersReducer, state)
const loaded = (...riders: Rider[]): RidersAction => ({ type: 'ridersLoaded', riders })
const toggled = (riderId: number): RidersAction => ({ type: 'riderToggled', riderId })
const picked = (season: number): RidersAction => ({ type: 'rosterPicked', team: 'main', season })
const cleared: RidersAction = { type: 'selectionCleared' }
const ids = (state: RidersState) => state.selected.map((s) => s.riderId)

const [ada, ben, cleo, dan] = [rider(1, 'Ada'), rider(2, 'Ben'), rider(3, 'Cleo'), rider(4, 'Dan')]
const START = run(INITIAL_STATE, { type: 'teamsLoaded', teams: TEAMS })

test('the main team and its newest season are chosen first', () => {
  expect(START.roster).toEqual({ team: 'main', season: 2026 })
})

test('without any roster nothing is chosen', () => {
  const state = run(INITIAL_STATE, { type: 'teamsLoaded', teams: [{ team: 'main', seasons: [] }] })
  expect(state.roster).toBeNull()
})

test('a new roster selects its first three riders, those with rides first', () => {
  expect(ids(run(START, loaded(ada, ben, cleo, dan)))).toEqual([1, 2, 3])
  expect(ids(run(START, loaded(rider(1, 'Ada', false), ben, cleo, dan)))).toEqual([2, 3, 4])
  expect(ids(run(START, loaded(rider(1, 'Ada', false))))).toEqual([1])
})

test('selected riders who are also on the next roster stay, and the others are dropped', () => {
  const state = run(START, loaded(ada, ben, cleo), picked(2024), loaded(cleo, dan))
  expect(ids(state)).toEqual([3])
  expect(state.selected[0].color).toBe(2)
})

test('none of the selected riders on the next roster: its first three', () => {
  expect(ids(run(START, loaded(ada), picked(2024), loaded(ben, cleo, dan)))).toEqual([2, 3, 4])
})

test('clicks made while the same roster loads again are kept, also when nobody is left selected', () => {
  const first = run(START, loaded(ada, ben, cleo, dan))
  expect(ids(run(first, toggled(1), toggled(4), loaded(ada, ben, cleo, dan)))).toEqual([2, 3, 4])
  expect(ids(run(first, toggled(1), toggled(2), toggled(3), loaded(ada, ben, cleo, dan)))).toEqual([])
})

test('clearing deselects everyone and changes nothing else', () => {
  const state = run(START, loaded(ada, ben, cleo, dan), requested, found(3, 4))
  expect(run(state, cleared)).toEqual({ ...state, selected: [] })
})

test('a cleared selection stays empty in other dates, and a new roster selects its first three riders', () => {
  const state = run(START, loaded(ada, ben, cleo, dan), cleared, loaded(ada, ben, cleo, dan))
  expect(ids(state)).toEqual([])
  expect(ids(run(state, picked(2024), loaded(ada, ben, cleo, dan)))).toEqual([1, 2, 3])
  const otherTeam: RidersAction = { type: 'rosterPicked', team: 'development', season: 2026 }
  expect(ids(run(state, otherTeam, loaded(ben, cleo, dan)))).toEqual([2, 3, 4])
})

test('choosing the open season again changes nothing', () => {
  const state = run(START, loaded(ada))
  expect(run(state, picked(2026))).toBe(state)
})

test('classes that fail to load for new dates take the old ones away', () => {
  const dates = { start: '2026-12-01', end: '2026-12-20' }
  const state = run(START, { type: 'classesLoaded', classes: [], dates }, { type: 'classesFailed', message: 'No.' })
  expect(state).toMatchObject({ classes: null, classesDates: null, classesError: 'No.' })
})

test('a rider keeps their colour when others leave, and a new rider takes the free one', () => {
  const state = run(START, loaded(ada, ben, cleo, dan), toggled(1), toggled(4))
  expect(state.selected).toEqual([
    { riderId: 2, color: 1, shape: 0 },
    { riderId: 3, color: 2, shape: 0 },
    { riderId: 4, color: 0, shape: 0 },
  ])
})

test('colours repeat only when all are taken', () => {
  const clicks = Array.from({ length: RIDER_COLORS + 1 }, (_, i) => toggled(i + 1))
  expect(run(START, ...clicks).selected.map((s) => s.color)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 0])
})

test('riders who share a colour have different shapes, also after others leave', () => {
  const clicks = Array.from({ length: 3 * RIDER_COLORS }, (_, i) => toggled(i + 1))
  const looks = (state: RidersState) => state.selected.map((s) => `${s.color} ${s.shape}`)
  const many = run(START, ...clicks)
  expect(new Set(looks(many)).size).toBe(24)
  // Rider 9 has the first colour in its second shape. The rider who takes the free place gets that look.
  const swapped = run(many, toggled(9), toggled(30))
  expect(swapped.selected.at(-1)).toEqual({ riderId: 30, color: 0, shape: 1 })
  expect(new Set(looks(swapped)).size).toBe(24)
})

test('sorting', () => {
  const selected = [{ riderId: 4, color: 0, shape: 0 }, { riderId: 2, color: 1, shape: 0 }]
  const names = (order: Parameters<typeof sortRiders>[1], pinned: number[] = []) =>
    sortRiders([cleo, ada, dan, ben], order, selected, pinned).map((r) => r.name)
  expect(names('name-asc')).toEqual(['Ada', 'Ben', 'Cleo', 'Dan'])
  expect(names('name-desc')).toEqual(['Dan', 'Cleo', 'Ben', 'Ada'])
  expect(names('selected')).toEqual(['Ben', 'Dan', 'Ada', 'Cleo'])
  // Pinned riders first, in the same order. 99 isn't on this roster.
  const pinned = [cleo.rider_id, 99, ben.rider_id]
  expect(names('name-asc', pinned)).toEqual(['Ben', 'Cleo', 'Ada', 'Dan'])
  expect(names('name-desc', pinned)).toEqual(['Cleo', 'Ben', 'Dan', 'Ada'])
  expect(names('selected', pinned)).toEqual(['Ben', 'Cleo', 'Dan', 'Ada'])
})

test('earlier team names show their years', () => {
  expect(teamNames(TEAMS[0]).map(teamNameLabel)).toEqual(['NSN Cycling Team', 'Israel - Premier Tech (2023-2024)'])
  const oneYear = teamNames({ team: 'main', seasons: [{ season: 2026, name: 'B' }, { season: 2025, name: 'A' }] })
  expect(oneYear.map(teamNameLabel)).toEqual(['B', 'A (2025)'])
})

// --- The power filter

const CHOICE = { duration: '5min', unit: 'W', percentile: '50', months: '3' } as const
const requested: RidersAction = { type: 'filterRequested', choice: CHOICE }
const found = (...rider_ids: number[]): RidersAction => ({
  type: 'filterLoaded',
  choice: CHOICE,
  result: { start_date: '2026-09-24', end_date: '2026-12-24', threshold: 472, rider_ids },
})
const reset: RidersAction = { type: 'filterReset' }

test('the filter selects exactly the riders it found, and a rider who was selected keeps their look', () => {
  const first = run(START, loaded(ada, ben, cleo, dan))
  const state = run(first, requested, found(4, 3))
  expect(state.selected).toEqual([{ riderId: 3, color: 2, shape: 0 }, { riderId: 4, color: 0, shape: 0 }])
})

test('reset brings back who was selected before the first filter', () => {
  const first = run(START, loaded(ada, ben, cleo, dan))
  const state = run(first, requested, found(4), toggled(1), requested, found(2), reset)
  expect(state.selected).toEqual(first.selected)
  expect(state.filter).toEqual(INITIAL_STATE.filter)
})

test('a filter that finds nobody keeps the selection, and reset keeps the clicks made since', () => {
  const state = run(START, loaded(ada, ben, cleo, dan), requested, found())
  expect(ids(state)).toEqual([1, 2, 3])
  expect(ids(run(state, toggled(4), reset))).toEqual([1, 2, 3, 4])
})

test('reset after clearing brings back the selection from before the filter, unless the filter found nobody', () => {
  const first = run(START, loaded(ada, ben, cleo, dan))
  expect(run(first, requested, found(4), cleared, reset).selected).toEqual(first.selected)
  expect(run(first, requested, found(), cleared, reset).selected).toEqual([])
})

test('a filter that fails changes nothing', () => {
  const state = run(START, loaded(ada, ben, cleo, dan), requested, found(4), requested)
  const failed = run(state, { type: 'filterFailed', message: 'No.' })
  expect(failed.selected).toBe(state.selected)
  expect(failed.filter.applied).toBe(state.filter.applied)
})

test('another roster ends the filter, and the same roster in other dates does not', () => {
  const state = run(START, loaded(ada, ben, cleo), requested, found(3))
  expect(run(state, loaded(ada, ben, cleo)).filter.applied).toBe(state.filter.applied)
  expect(run(state, picked(2024)).filter).toEqual(INITIAL_STATE.filter)
})

test('riders the filter found are above pinned riders', () => {
  const names = (pinned: number[]) => sortRiders([ada, ben, cleo, dan], 'name-asc', [], pinned, [3, 4]).map((r) => r.name)
  expect(names([])).toEqual(['Cleo', 'Dan', 'Ada', 'Ben'])
  expect(names([4, 2])).toEqual(['Dan', 'Cleo', 'Ben', 'Ada'])
})
