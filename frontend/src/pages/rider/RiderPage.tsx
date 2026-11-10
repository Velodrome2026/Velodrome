import { useEffect, useMemo } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { getRider, getRiderRides, type Ride, type RiderProfile, type RiderRides, type RiderSeason } from '../../api'
import { Chart } from '../../charts/Chart'
import { useChartTokens } from '../../charts/theme'
import {
  Badge,
  DataState,
  DataTable,
  EmptyState,
  Panel,
  SegmentedControl,
  Select,
  Skeleton,
  Stat,
  StatStrip,
  type Column,
} from '../../components'
import { usePageTitle } from '../../layout/pageTitle'
import { formatDate, formatDuration, formatNumber } from '../../lib/format'
import { useApi } from '../../lib/useApi'
import { MEASURES, volumeSummary, weeklyVolumeOption, type VolumeMeasure } from './charts'
import { PowerCurvePanel } from './PowerCurvePanel'
import { RacesPanel } from './RacesPanel'
import { TrainingLoadPanel } from './TrainingLoadPanel'
import { HealthPanel } from './HealthPanel'
import { QuestionnairePanel } from './QuestionnairePanel'
import { WellnessPanel } from './WellnessPanel'
import type { PowerUnit } from './powerCurve'
import styles from './RiderPage.module.css'

const RELATION_NOTE: Record<RiderSeason['relation'], string | null> = {
  with_team: null,
  before_joining: "Before joining the team. These rides come from the rider's own TrainingPeaks history.",
  after_leaving: "After leaving the team. These rides come from the rider's own TrainingPeaks history.",
  gap: 'Not on the team roster this season.',
}

function seasonLabel(s: RiderSeason): string {
  if (s.relation === 'before_joining') return `${s.season}, before joining`
  if (s.relation === 'after_leaving') return `${s.season}, after leaving`
  if (s.relation === 'gap') return `${s.season}, not on the team`
  return String(s.season)
}

/** Default season: the latest with the team that has rides, else the latest with rides, else the latest. */
function defaultSeason(seasons: RiderSeason[]): RiderSeason | undefined {
  return (
    seasons.find((s) => s.relation === 'with_team' && s.rides > 0) ?? seasons.find((s) => s.rides > 0) ?? seasons[0]
  )
}

function teamYears(p: RiderProfile): string {
  return p.first_team_season === p.last_team_season
    ? `on the team in ${p.first_team_season}`
    : `on the team ${p.first_team_season}–${p.last_team_season}`
}

type Present = { power: boolean; heartRate: boolean; intensity: boolean }

function rideColumns(riderId: number, present: Present): Column<Ride>[] {
  const list: Column<Ride>[] = [
    {
      key: 'date',
      header: 'Date',
      value: (r) => r.start,
      render: (r) => formatDate(r.start),
      width: '120px',
    },
    {
      key: 'title',
      header: 'Ride',
      value: (r) => r.title,
      render: (r) => (
        <span className={styles.rideTitle}>
          <Link to={`/riders/${riderId}/rides/${r.id}`} className={styles.titleText} title={r.title ?? undefined}>
            {r.title ?? 'Untitled ride'}
          </Link>
          {r.is_race && <Badge tone="info">Race</Badge>}
        </span>
      ),
    },
    { key: 'time', header: 'Time', value: (r) => r.hours, numeric: true, render: (r) => formatDuration(r.hours) },
    { key: 'distance', header: 'Distance', unit: 'km', value: (r) => r.distance_km, numeric: true, render: (r) => formatNumber(r.distance_km, 1) },
    { key: 'climbing', header: 'Climbing', unit: 'm', value: (r) => r.elevation_m, numeric: true, render: (r) => formatNumber(r.elevation_m) },
    { key: 'tss', header: 'TSS', value: (r) => r.tss, numeric: true, render: (r) => formatNumber(r.tss) },
  ]
  if (present.intensity)
    list.push({ key: 'if', header: 'IF', value: (r) => r.intensity_factor, numeric: true, render: (r) => formatNumber(r.intensity_factor, 2) })
  if (present.power)
    list.push(
      { key: 'avg', header: 'Avg power', unit: 'W', value: (r) => r.avg_power, numeric: true, render: (r) => formatNumber(r.avg_power) },
      { key: 'np', header: 'NP', unit: 'W', value: (r) => r.normalized_power, numeric: true, render: (r) => formatNumber(r.normalized_power) },
    )
  if (present.heartRate)
    list.push({ key: 'hr', header: 'Avg HR', unit: 'bpm', value: (r) => r.avg_hr, numeric: true, render: (r) => formatNumber(r.avg_hr) })
  return list
}

function missingNote(season: number, present: Present): string | null {
  const missing = [!present.power && 'power', !present.heartRate && 'heart rate'].filter(Boolean)
  if (!missing.length) return null
  return `No ${missing.join(' or ')} for these rides in ${season}.`
}

const MEASURE_OPTIONS = (Object.keys(MEASURES) as VolumeMeasure[]).map((value) => ({ value, label: MEASURES[value].label }))

/** One rider: their seasons, and a season's rides and weekly volume. */
export function RiderPage() {
  const riderId = Number(useParams().riderId)
  const [params, setParams] = useSearchParams()
  const tokens = useChartTokens()

  const profile = useApi(Number.isFinite(riderId) ? `rider:${riderId}` : null, (signal) => getRider(riderId, signal))
  // A rider stored under two ids answers with the main one: move the address there.
  const navigate = useNavigate()
  const mainId = profile.data?.id
  useEffect(() => {
    if (mainId !== undefined && mainId !== riderId) navigate(`/riders/${mainId}${window.location.search}`, { replace: true })
  }, [mainId, riderId, navigate])
  const seasons = profile.data?.seasons ?? []
  const requested = Number(params.get('season'))
  const season = seasons.find((s) => s.season === requested) ?? defaultSeason(seasons)
  const measure = (params.get('measure') as VolumeMeasure | null) ?? 'hours'
  const powerUnit: PowerUnit = params.get('power') === 'w' ? 'w' : 'wkg'

  const rides = useApi<RiderRides>(season ? `rides:${riderId}:${season.season}` : null, (signal) =>
    getRiderRides(riderId, season!.season, signal),
  )

  // Back to the Riders list, on the season being looked at when it was a team season.
  const backSeason = season?.relation === 'with_team' ? `?season=${season.season}` : ''
  usePageTitle(profile.data ? { title: profile.data.name, back: { to: `/riders${backSeason}`, label: 'Riders' } } : null)

  function update(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(changes)) {
      if (v === null) next.delete(k)
      else next.set(k, v)
    }
    setParams(next, { replace: true })
  }

  const view = useMemo(() => {
    const list = rides.data?.rides ?? []
    const present: Present = {
      power: list.some((r) => r.avg_power !== null || r.normalized_power !== null),
      heartRate: list.some((r) => r.avg_hr !== null),
      intensity: list.some((r) => r.intensity_factor !== null),
    }
    return { present, columns: rideColumns(riderId, present) }
  }, [rides.data, riderId])

  const chartOption = useMemo(
    () => (rides.data ? weeklyVolumeOption(rides.data.weeks, measure, tokens) : null),
    [rides.data, measure, tokens],
  )

  if (profile.status === 'error' && /No team rider/.test(profile.error ?? '')) {
    return (
      <EmptyState
        title="No team rider with this id"
        height={320}
        action={
          <Link to="/riders" className={styles.backButton}>
            Back to Riders
          </Link>
        }
      >
        The address may be wrong, or the rider was never on one of our rosters.
      </EmptyState>
    )
  }
  if (profile.status !== 'ready' || !profile.data || !season) {
    return (
      <DataState status={profile.status === 'ready' ? 'empty' : profile.status} height={320} errorText={profile.error} onRetry={profile.retry}>
        {null}
      </DataState>
    )
  }

  const p = profile.data
  const summary = rides.data?.summary
  const relationNote = RELATION_NOTE[season.relation]
  const note = rides.data && rides.data.rides.length ? missingNote(season.season, view.present) : null

  return (
    <div className={styles.page}>
      <div className={styles.identity}>
        <p className={styles.facts}>
          {[p.nation, p.age !== null ? `age ${p.age} in ${p.last_team_season}` : null, teamYears(p)].filter(Boolean).join(', ')}
        </p>
        <div className={styles.toolbar}>
          <Select
            label="Season"
            options={seasons.map((s) => ({ value: String(s.season), label: seasonLabel(s) }))}
            value={String(season.season)}
            onChange={(v) => update({ season: v })}
          />
          {season.team_name && (
            <span className={styles.teamName}>
              {season.team_name}
              {season.role === 'development' && ' (development team)'}
              {season.status === 'trainee' && ', trainee'}
            </span>
          )}
        </div>
      </div>

      {relationNote && (
        <p className={styles.relation} role="note">
          {relationNote}
        </p>
      )}

      {rides.status === 'loading' ? (
        <Skeleton height={104} label="Loading season numbers" />
      ) : (
        summary && (
          <StatStrip label={`${p.name}, ${season.season} in numbers`}>
            <Stat label="Rides" value={summary.rides} />
            <Stat label="Hours" value={summary.rides ? summary.hours : null} />
            <Stat label="Distance" value={summary.rides ? summary.distance_km : null} unit="km" />
            <Stat label="Climbing" value={summary.rides ? summary.elevation_m : null} unit="m" />
            <Stat label="TSS" value={summary.rides ? summary.tss : null} />
          </StatStrip>
        )
      )}

      <TrainingLoadPanel riderId={riderId} season={season.season} />

      <Panel
        title="Weekly volume"
        description={`${MEASURES[measure].label} per week, Monday to Sunday, ${season.season}`}
        actions={
          <SegmentedControl label="Measure" options={MEASURE_OPTIONS} value={measure} onChange={(v) => update({ measure: v === 'hours' ? null : v })} />
        }
      >
        <DataState
          status={rides.status === 'ready' && !rides.data?.rides.length ? 'empty' : rides.status}
          height={260}
          emptyTitle={`No rides in ${season.season}`}
          emptyText="Pick another season."
          errorText={rides.error}
          onRetry={rides.retry}
        >
          {chartOption && rides.data && (
            <Chart option={chartOption} height={260} summary={volumeSummary(rides.data.weeks, measure)} />
          )}
        </DataState>
      </Panel>

      <PowerCurvePanel
        riderId={riderId}
        season={season.season}
        unit={powerUnit}
        onUnit={(u) => update({ power: u === 'wkg' ? null : u })}
      />

      <RacesPanel riderId={riderId} season={season.season} />

      {/* How the rider is: device readings, their own answers, health reports. */}
      <WellnessPanel riderId={riderId} season={season.season} />

      <QuestionnairePanel riderId={riderId} season={season.season} />

      <HealthPanel riderId={riderId} season={season.season} />

      <Panel
        title="Rides"
        description={
          <>
            {summary ? `${formatNumber(summary.rides)} rides in ${season.season}, newest first. Sort by any column.` : 'Rides in the season.'}
            {note && <span className={styles.note}> {note}</span>}
          </>
        }
        flush
        footnote="Open a ride for its minute-by-minute charts and route (2023–2024 rides). Heart rate for 2023–2024 comes from the minute data. Each ride is counted once. Impossible values (ride time over 12 h, TSS over 1,000, climbing over 8,000 m, IF over 1.6, average power over 600 W, heart rate outside 60–210) show as –. Race marks the rides whose title names a race or stage; many race days aren't titled that way."
      >
        <DataState
          status={rides.status === 'ready' && !rides.data?.rides.length ? 'empty' : rides.status}
          height={240}
          emptyTitle={`No rides in ${season.season}`}
          emptyText="Pick another season."
          errorText={rides.error}
          onRetry={rides.retry}
        >
          <DataTable
            caption={`${p.name}'s rides in ${season.season}`}
            columns={view.columns}
            rows={rides.data?.rides ?? []}
            getRowKey={(r) => r.id}
            initialSort={{ key: 'date', direction: 'desc' }}
            maxHeight="560px"
          />
        </DataState>
      </Panel>
    </div>
  )
}
