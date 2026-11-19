import { useMemo } from 'react'
import { getRaces, getRiders, getSeasons, type RidersResponse, type Season } from '../../api'
import { DataState, SegmentedControl, Select, Skeleton, Stat, StatStrip } from '../../components'
import { formatNumber, plural } from '../../lib/format'
import { useApi } from '../../lib/useApi'
import { useUrlFilters } from '../../lib/useUrlFilters'
import { ExpectationsPanel } from './ExpectationsPanel'
import { RaceResultsPanel } from './RaceResultsPanel'
import { RiderVolumePanel } from './RiderVolumePanel'
import { TeamTrainingPanel } from './TeamTrainingPanel'
import { raceMonths } from './raceMonths'
import { ridersOf, trainingTotals, type Measure, type TeamFilter } from './training'
import styles from './AnalyticsPage.module.css'

const TEAM_FILTERS: { value: TeamFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'main', label: 'Main team' },
  { value: 'development', label: 'Development' },
]

const MEASURE_OPTIONS: { value: Measure; label: string }[] = [
  { value: 'hours', label: 'Hours' },
  { value: 'tss', label: 'TSS' },
]

/** The landing page: the season's training and race results for the team, at a glance. */
export function AnalyticsPage() {
  const [params, update] = useUrlFilters()
  const seasons = useApi('seasons', (signal) => getSeasons(signal), (list) => list.length === 0)

  const requested = Number(params.get('season'))
  const season: Season | undefined = seasons.data?.find((s) => s.season === requested) ?? seasons.data?.[0]
  // A team choice only when both teams have riders (2025 in the dev backup is development only).
  const hasDevelopment = (season?.development_riders ?? 0) > 0 && (season?.development_riders ?? 0) < (season?.riders ?? 0)
  const teamParam = params.get('team')
  const team: TeamFilter = hasDevelopment && (teamParam === 'main' || teamParam === 'development') ? teamParam : 'all'
  const role = team === 'all' ? null : team
  const measure: Measure = params.get('measure') === 'tss' ? 'tss' : 'hours'

  const riders = useApi<RidersResponse>(season ? `riders:${season.season}` : null, (signal) => getRiders(season!.season, signal))
  const races = useApi(
    season ? `races:${season.season}:${team}` : null,
    (signal) => getRaces(season!.season, role, signal),
    (list) => list.races.length === 0,
  )

  const teamRiders = useMemo(() => ridersOf(riders.data?.riders ?? [], team), [riders.data, team])
  const months = useMemo(() => raceMonths(races.data?.races ?? []), [races.data])

  if (seasons.status !== 'ready' || !season) {
    return (
      <div className={styles.page}>
        <DataState
          status={seasons.status === 'ready' ? 'empty' : seasons.status}
          height={320}
          emptyTitle="No team rosters in the database"
          emptyText="The roster table has no rows for our teams. Check that the database copy was restored."
          errorText={seasons.error}
          onRetry={seasons.retry}
        >
          {null}
        </DataState>
      </div>
    )
  }

  const year = season.season
  const totals = trainingTotals(teamRiders)
  // The race form covers some seasons only: outside them the race numbers are missing, not zero.
  const raceTotals = races.data?.seasons.includes(year) ? races.data.totals : null
  const stripLoading = riders.status === 'loading' || races.status === 'loading'
  // A failed race request is not "no races": say so under the missing numbers.
  const raceHint = races.status === 'error' ? 'Could not be loaded' : undefined
  // With one team chosen, results without a team are not in the race numbers: say how many.
  const left = role ? (races.data?.totals.without_team_rows ?? 0) : 0
  const withoutTeam = left ? `${plural(left, 'result')} without a team left out` : undefined
  // The same selection on the Riders and Races pages.
  const selection = new URLSearchParams({ season: String(year), ...(role ? { team: role } : {}) }).toString()

  return (
    <div className={styles.page}>
      <div className={styles.toolbar}>
        <Select
          label="Season"
          options={seasons.data!.map((s) => ({ value: String(s.season), label: String(s.season) }))}
          value={String(year)}
          onChange={(v) => update({ season: v === String(seasons.data![0].season) ? null : v, team: null })}
        />
        {hasDevelopment && (
          <SegmentedControl label="Team" options={TEAM_FILTERS} value={team} onChange={(v) => update({ team: v === 'all' ? null : v })} />
        )}
        <SegmentedControl
          label="Training measured in"
          options={MEASURE_OPTIONS}
          value={measure}
          onChange={(v) => update({ measure: v === 'hours' ? null : v })}
        />
        {season.main_team_name && <span className={styles.teamName}>{season.main_team_name}</span>}
      </div>

      {stripLoading ? (
        <Skeleton height={104} label="Loading season numbers" />
      ) : (
        riders.status === 'ready' && (
          <StatStrip label={`${year} season in numbers`}>
            <Stat
              label="Riders"
              value={totals.riders}
              hint={
                totals.riders === 0 ? undefined : totals.withRides < totals.riders ? `${formatNumber(totals.withRides)} with rides` : 'All with rides'
              }
            />
            <Stat label="Rides" value={totals.rides} />
            <Stat label="Hours" value={totals.hours} />
            <Stat
              label="Races"
              value={raceTotals?.races ?? null}
              hint={raceTotals ? `${plural(raceTotals.race_days, 'race day')} entered` : raceHint}
            />
            <Stat label="Wins" value={raceTotals?.wins ?? null} hint={raceTotals ? plural(raceTotals.podiums, 'podium') : raceHint} />
            <Stat label="UCI points" value={raceTotals?.uci_points ?? null} hint={raceTotals ? withoutTeam : raceHint} />
          </StatStrip>
        )
      )}

      <TeamTrainingPanel season={year} team={role} measure={measure} />

      <div className={styles.columns}>
        <RiderVolumePanel season={year} measure={measure} riders={teamRiders} state={riders} ridersLink={`/riders?${selection}`} />
        <div className={styles.column}>
          <RaceResultsPanel season={year} team={role} months={months} state={races} racesLink={`/races?season=${year}`} />
          <ExpectationsPanel season={year} team={role} months={months} state={races} />
        </div>
      </div>
    </div>
  )
}
