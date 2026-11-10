import { Fragment, useMemo } from 'react'
import { Link, useSearchParams } from 'react-router'
import { getRiders, getSeasons, type Rider, type RidersResponse, type Season } from '../../api'
import {
  Badge,
  CoverageMeter,
  DataState,
  DataTable,
  Panel,
  SegmentedControl,
  Select,
  Skeleton,
  Stat,
  StatStrip,
  type Column,
} from '../../components'
import { formatDate, formatNumber } from '../../lib/format'
import { useApi } from '../../lib/useApi'
import styles from './RidersPage.module.css'

type TeamFilter = 'all' | 'main' | 'development'

const TEAM_FILTERS: { value: TeamFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'main', label: 'Main team' },
  { value: 'development', label: 'Development' },
]

const monthName = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { month: 'short' })

/** "Moved to the main team in Jul" for riders with more than one team in the season. */
function movedNote(rider: Rider): string | null {
  if (rider.teams.length < 2) return null
  const last = rider.teams[rider.teams.length - 1]
  const to = last.role === 'main' ? 'main team' : 'development team'
  return last.start_date ? `Moved to the ${to} in ${monthName(last.start_date)}` : `Moved to the ${to}`
}

function RiderName({ rider }: { rider: Rider }) {
  const moved = movedNote(rider)
  return (
    <span className={styles.riderCell}>
      <Link to={`/riders/${rider.id}`} className={styles.riderLink}>
        {rider.name}
      </Link>
      {rider.status === 'trainee' && <Badge>Trainee</Badge>}
      {moved && (
        <span title={moved}>
          <Badge tone="info">Moved</Badge>
          <span className="visually-hidden">{moved}</span>
        </span>
      )}
    </span>
  )
}

/** Which data columns have anything in them this season. Empty ones are left out and named instead. */
type DataColumns = { power: boolean; heartRate: boolean; wellness: boolean }

function columns(showTeam: boolean, data: DataColumns): Column<Rider>[] {
  const list: Column<Rider>[] = [
    { key: 'name', header: 'Rider', value: (r) => r.name, render: (r) => <RiderName rider={r} /> },
  ]
  if (showTeam) list.push({ key: 'team', header: 'Team', value: (r) => (r.role === 'main' ? 'Main' : 'Development') })
  list.push(
    { key: 'nation', header: 'Nation', value: (r) => r.nation },
    { key: 'age', header: 'Age', value: (r) => r.age, numeric: true },
    { key: 'rides', header: 'Rides', value: (r) => r.rides, numeric: true, render: (r) => formatNumber(r.rides) },
    { key: 'hours', header: 'Hours', value: (r) => r.hours, numeric: true, render: (r) => formatNumber(r.hours) },
    { key: 'tss', header: 'TSS', value: (r) => r.tss, numeric: true, render: (r) => formatNumber(r.tss) },
    { key: 'last', header: 'Last ride', value: (r) => r.last_ride, render: (r) => formatDate(r.last_ride) },
  )
  if (data.power)
    list.push({
      key: 'power',
      header: 'Power',
      value: (r) => r.coverage.power_curve,
      numeric: true,
      render: (r) => <CoverageMeter value={r.coverage.power_curve} label={`${r.name}: rides with a power curve`} />,
    })
  if (data.heartRate)
    list.push({
      key: 'hr',
      header: 'Heart rate',
      value: (r) => r.coverage.heart_rate,
      numeric: true,
      render: (r) => <CoverageMeter value={r.coverage.heart_rate} label={`${r.name}: rides with heart rate`} />,
    })
  if (data.wellness)
    list.push({
      key: 'wellness',
      header: 'Wellness',
      unit: 'days',
      value: (r) => r.coverage.wellness_days,
      numeric: true,
      render: (r) => (r.coverage.wellness_days ? formatNumber(r.coverage.wellness_days) : <span className={styles.none}>None</span>),
    })
  return list
}

function missingDataNote(season: number, data: DataColumns): string | null {
  const missing = [
    !data.power && 'power curves',
    !data.heartRate && 'heart rate',
    !data.wellness && 'wellness data',
  ].filter(Boolean) as string[]
  if (missing.length === 0) return null
  const list = missing.length === 1 ? missing[0] : `${missing.slice(0, -1).join(', ')} or ${missing[missing.length - 1]}`
  return `No ${list} in the database for ${season}.`
}

/** The team's riders in a season: who rode, how much, and how much of their data exists. */
export function RidersPage() {
  const [params, setParams] = useSearchParams()
  const seasons = useApi('seasons', (signal) => getSeasons(signal), (list) => list.length === 0)

  const requested = Number(params.get('season'))
  const season: Season | undefined = seasons.data?.find((s) => s.season === requested) ?? seasons.data?.[0]
  const team = (params.get('team') as TeamFilter | null) ?? 'all'

  const riders = useApi<RidersResponse>(season ? `riders:${season.season}` : null, (signal) =>
    getRiders(season!.season, signal),
  )

  function update(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(changes)) {
      if (v === null) next.delete(k)
      else next.set(k, v)
    }
    setParams(next, { replace: true })
  }

  const hasDevelopment = (season?.development_riders ?? 0) > 0
  const view = useMemo(() => {
    const all = riders.data?.riders ?? []
    const filtered = !hasDevelopment || team === 'all' ? all : all.filter((r) => r.role === team)
    const withRides = filtered.filter((r) => r.rides > 0)
    const data: DataColumns = {
      power: all.some((r) => (r.coverage.power_curve ?? 0) > 0),
      heartRate: all.some((r) => (r.coverage.heart_rate ?? 0) > 0),
      wellness: all.some((r) => r.coverage.wellness_days > 0),
    }
    return {
      withRides,
      withoutRides: filtered.filter((r) => r.rides === 0),
      data,
      columns: columns(hasDevelopment, data),
    }
  }, [riders.data, team, hasDevelopment])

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

  const summary = riders.data?.summary
  const note = riders.data ? missingDataNote(season.season, view.data) : null
  const noun = (n: number) => (n === 1 ? 'rider' : 'riders')

  return (
    <div className={styles.page}>
      <div className={styles.toolbar}>
        <Select
          label="Season"
          options={seasons.data!.map((s) => ({ value: String(s.season), label: String(s.season) }))}
          value={String(season.season)}
          onChange={(v) => update({ season: v, team: null })}
        />
        {hasDevelopment && (
          <SegmentedControl
            label="Team"
            options={TEAM_FILTERS}
            value={team}
            onChange={(v) => update({ team: v === 'all' ? null : v })}
          />
        )}
        {season.main_team_name && <span className={styles.teamName}>{season.main_team_name}</span>}
      </div>

      {riders.status === 'loading' ? (
        <Skeleton height={104} label="Loading season numbers" />
      ) : (
        summary && (
          <StatStrip label={`${season.season} season in numbers`}>
            <Stat
              label="Riders"
              value={summary.riders}
              hint={summary.riders_with_rides < summary.riders ? `${summary.riders_with_rides} with rides` : 'All with rides'}
            />
            <Stat label="Rides" value={summary.rides} />
            <Stat label="Hours" value={summary.hours} />
            <Stat
              label="Rides with a power curve"
              value={summary.power_curve}
              text={summary.power_curve === null ? undefined : `${Math.round(summary.power_curve * 100)}%`}
            />
            <Stat label="Last ride" value={null} text={formatDate(summary.last_ride)} />
          </StatStrip>
        )
      )}

      <Panel
        title="Roster"
        description={
          <>
            Riders on the team in {season.season}. Open a rider to see their rides and trends.
            {note && <span className={styles.note}> {note}</span>}
          </>
        }
        flush
        footnote="Riders come from the season roster. Rides from before a rider joined the team are not counted. Each ride is counted once; impossible ride times and TSS values are left out. Power and heart rate show the share of each rider's rides that have that data; for 2023–2024, heart rate comes from the minute data."
      >
        <DataState
          status={riders.status === 'ready' && view.withRides.length === 0 ? 'empty' : riders.status}
          height={360}
          emptyTitle={view.withoutRides.length ? 'No rides recorded for these riders' : 'No riders for this filter'}
          emptyText={view.withoutRides.length ? undefined : 'Try All, or another season.'}
          errorText={riders.error}
          onRetry={riders.retry}
        >
          <DataTable
            caption={`Team riders with rides in ${season.season}`}
            columns={view.columns}
            rows={view.withRides}
            getRowKey={(r) => r.id}
            initialSort={{ key: 'name', direction: 'asc' }}
          />
        </DataState>
        {riders.status === 'ready' && view.withoutRides.length > 0 && (
          <p className={styles.noRides}>
            <span className={styles.noRidesLabel}>
              No rides recorded for {view.withoutRides.length} {noun(view.withoutRides.length)}:
            </span>{' '}
            {view.withoutRides.map((r, i) => (
              <Fragment key={r.id}>
                {i > 0 && ', '}
                <Link to={`/riders/${r.id}`}>{r.name}</Link>
                {hasDevelopment && team === 'all' && r.role === 'development' && <span className={styles.dim}> (development)</span>}
              </Fragment>
            ))}
          </p>
        )}
      </Panel>
    </div>
  )
}
