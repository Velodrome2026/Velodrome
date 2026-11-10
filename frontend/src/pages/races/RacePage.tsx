import { useMemo } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { getRace, type RaceResult } from '../../api'
import { Chart } from '../../charts/Chart'
import { useChartTokens } from '../../charts/theme'
import { DataState, DataTable, EmptyState, Panel, Select, Stat, StatStrip } from '../../components'
import { usePageTitle } from '../../layout/pageTitle'
import { formatDate, formatNumber } from '../../lib/format'
import { useApi } from '../../lib/useApi'
import { gcOption, gcSummary, MAX_GC_RIDERS } from './raceCharts'
import { resultColumns } from './columns'
import { metShare } from './races'
import styles from './Races.module.css'

const ALL = 'all'

function dayLabel(r: RaceResult): string {
  return `${r.stage ?? 'Race'}, ${formatDate(r.date)}`
}

/** "Derek Gee, 4 times" or "Derek Gee, Marco Frigo". */
function bestBy(rs: RaceResult[]): string {
  const counts = new Map<string, number>()
  for (const r of rs) counts.set(r.rider_name, (counts.get(r.rider_name) ?? 0) + 1)
  return [...counts].map(([name, n]) => (n > 1 ? `${name}, ${n} times` : name)).join('; ')
}

/** One race in a season: every result our riders have in the form, per day. */
export function RacePage() {
  const { season: seasonParam, slug = '' } = useParams()
  const season = Number(seasonParam)
  const [params, setParams] = useSearchParams()
  const tokens = useChartTokens()
  const race = useApi(Number.isFinite(season) && slug ? `race:${season}:${slug}` : null, (signal) => getRace(season, slug, signal))
  const d = race.data
  usePageTitle(d ? { title: `${d.name} ${d.season}`, back: { to: `/races?season=${d.season}`, label: 'Races' } } : null)

  const days = useMemo(() => {
    const seen = new Map<string, RaceResult>()
    for (const r of d?.results ?? []) if (!seen.has(r.date)) seen.set(r.date, r)
    return [...seen.values()]
  }, [d])
  const day = params.get('day') ?? ALL
  const shown = useMemo(() => (d ? (day === ALL ? d.results : d.results.filter((r) => r.date === day)) : []), [d, day])
  const gc = useMemo(() => (d?.stage_race ? gcOption(d.results, tokens) : null), [d, tokens])

  if (race.status === 'error' && /No results/.test(race.error ?? '')) {
    return (
      <EmptyState
        title="No results for this race"
        height={320}
        action={
          <Link to={`/races${Number.isFinite(season) ? `?season=${season}` : ''}`} className={styles.link}>
            Back to Races
          </Link>
        }
      >
        The address may be wrong, or nobody entered results for it in this season.
      </EmptyState>
    )
  }
  if (race.status !== 'ready' || !d) {
    return (
      <DataState status={race.status === 'ready' ? 'empty' : race.status} height={320} errorText={race.error} onRetry={race.retry}>
        {null}
      </DataState>
    )
  }

  const placed = d.results.filter((r) => r.rank)
  const best = placed.length ? Math.min(...placed.map((r) => r.rank!)) : null
  const expectations = { Below: 0, Met: 0, Above: 0 }
  for (const r of d.results) if (r.ds_expectations) expectations[r.ds_expectations] += 1
  const met = metShare(expectations)
  const riders = new Set(d.results.map((r) => r.rider_id ?? r.rider_name)).size
  const points = d.results.reduce((sum, r) => sum + r.uci_points + r.gc_uci_points, 0)

  return (
    <div className={styles.page}>
      <p className={styles.facts}>
        {[d.race_class && `Class ${d.race_class}`, d.start === d.end ? formatDate(d.start) : `${formatDate(d.start)} – ${formatDate(d.end)}`, d.stage_race ? 'stage race' : 'one-day race']
          .filter(Boolean)
          .join(', ')}
      </p>

      <StatStrip label={`${d.name} ${d.season} in numbers`}>
        <Stat label="Riders" value={riders} />
        {d.stage_race && <Stat label="Stages entered" value={days.length} />}
        <Stat label="Best result" value={best} hint={best ? bestBy(placed.filter((r) => r.rank === best)) : undefined} />
        <Stat label="UCI points" value={points} />
        <Stat label="DS: met expectations" value={met} text={met === null ? undefined : `${Math.round(met * 100)}%`} />
      </StatStrip>

      {gc && (
        <Panel
          title="General classification"
          description={`Our riders' position in the general classification after each stage entered, 1st at the top (the best ${MAX_GC_RIDERS} at the end). Gaps in a line are days without a GC entry.`}
        >
          <Chart option={gc} height={300} summary={gcSummary(d.results)} />
        </Panel>
      )}

      <Panel
        title="Results"
        description={`Every result of ours in the form for ${d.name} ${d.season}. Names in italics aren't matched to a rider yet.`}
        actions={
          d.stage_race && days.length > 1 ? (
            <Select
              label="Day"
              options={[{ value: ALL, label: 'All days' }, ...days.map((r) => ({ value: r.date, label: dayLabel(r) }))]}
              value={day}
              onChange={(v) => setParams(v === ALL ? {} : { day: v }, { replace: true })}
            />
          ) : undefined
        }
        flush
        footnote="Result is the day's placing (DNF did not finish, DNS did not start, OTL outside the time limit). Gap is the time behind the day's winner, s.t. the same time. DS rating is the average of the DS's 0–5 ratings for fitness, race IQ, health and attitude; own rating is the rider's average for fitness, performance and plan execution. Power and W/kg come from the rider's file for the day, with the weight entered in the form."
      >
        <DataTable
          caption={`${d.name} ${d.season} results`}
          columns={resultColumns({ rider: true, stage: d.stage_race && day === ALL })}
          rows={shown}
          getRowKey={(r) => `${r.date}-${r.rider_name}`}
          initialSort={{ key: 'date', direction: 'asc' }}
          maxHeight="640px"
        />
        {shown.length > 0 && (
          <p className={`${styles.dim} ${styles.bodyPad}`}>
            {formatNumber(shown.length)} results
            {day !== ALL && shown[0] ? ` on ${dayLabel(shown[0])}` : ''}.
          </p>
        )}
      </Panel>
    </div>
  )
}
