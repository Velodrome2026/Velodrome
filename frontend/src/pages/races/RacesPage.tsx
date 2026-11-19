import { useSearchParams } from 'react-router'
import { getRaces, type Expectations, type RaceSummary } from '../../api'
import { metShare } from './races'
import { Badge, DataState, DataTable, Panel, Select, Skeleton, Stat, StatStrip, type Column } from '../../components'
import { formatDate, formatNumber } from '../../lib/format'
import { useApi } from '../../lib/useApi'
import { RaceLink, RiderLink } from './results'
import styles from './Races.module.css'

const dates = (r: RaceSummary) => (r.start === r.end ? formatDate(r.start) : `${formatDate(r.start)} – ${formatDate(r.end)}`)

function Verdicts({ e }: { e: Expectations }) {
  if (!e.Below && !e.Met && !e.Above) return <span className={styles.dim}>–</span>
  return (
    <span className={styles.verdict}>
      {e.Above > 0 && <Badge tone="success">{e.Above} above</Badge>}
      {e.Met > 0 && <Badge>{e.Met} met</Badge>}
      {e.Below > 0 && <Badge tone="warning">{e.Below} below</Badge>}
    </span>
  )
}

function columns(season: number): Column<RaceSummary>[] {
  return [
    { key: 'start', header: 'Dates', value: (r) => r.start, render: dates, width: '190px' },
    {
      key: 'name',
      header: 'Race',
      value: (r) => r.name,
      render: (r) => (
        <span className={styles.wrap}>
          <RaceLink season={season} slug={r.slug} name={r.name} />
        </span>
      ),
    },
    { key: 'class', header: 'Class', value: (r) => r.race_class },
    { key: 'days', header: 'Days entered', value: (r) => r.days, numeric: true },
    { key: 'riders', header: 'Riders', value: (r) => r.riders, numeric: true },
    {
      key: 'best',
      header: 'Best result',
      value: (r) => r.best?.rank ?? null,
      numeric: true,
      render: (r) =>
        r.best ? (
          <span className={styles.wrap}>
            <strong className={r.best.rank <= 3 ? styles.podium : undefined}>{r.best.rank}</strong>{' '}
            <RiderLink id={r.best.rider_id} name={r.best.rider_name} />
            {r.best.stage && <span className={styles.dim}>, {r.best.stage}</span>}
          </span>
        ) : (
          '–'
        ),
    },
    { key: 'uci', header: 'UCI points', value: (r) => r.uci_points, numeric: true, render: (r) => formatNumber(r.uci_points) },
    { key: 'verdict', header: 'DS: expectations', value: (r) => metShare(r.expectations), render: (r) => <Verdicts e={r.expectations} /> },
  ]
}

/** The season's races from the team's race-results form. */
export function RacesPage() {
  const [params, setParams] = useSearchParams()
  const requested = Number(params.get('season')) || null
  const list = useApi(`races:${requested ?? 'default'}`, (signal) => getRaces(requested, null, signal), (l) => l.races.length === 0)
  const l = list.data
  const met = l ? metShare(l.totals.expectations) : null
  const rated = l ? l.totals.expectations.Below + l.totals.expectations.Met + l.totals.expectations.Above : 0
  const endsThisSeason = l?.data_ends && Number(l.data_ends.slice(0, 4)) === l.season

  return (
    <div className={styles.page}>
      <div className={styles.toolbar}>
        {l ? (
          <Select
            label="Season"
            options={l.seasons.map((s) => ({ value: String(s), label: String(s) }))}
            value={String(l.season)}
            onChange={(v) => setParams({ season: v }, { replace: true })}
          />
        ) : (
          <Skeleton height={36} label="Loading seasons" />
        )}
      </div>

      {l && l.races.length > 0 && (
        <StatStrip label={`${l.season} races in numbers`}>
          <Stat label="Races" value={l.totals.races} hint={`${formatNumber(l.totals.race_days)} race days entered`} />
          <Stat label="Wins" value={l.totals.wins} hint={`${l.totals.podiums} podiums`} />
          <Stat label="UCI points" value={l.totals.uci_points} />
          <Stat
            label="DS: met expectations"
            value={met}
            text={met === null ? undefined : `${Math.round(met * 100)}%`}
            hint={rated ? `of ${formatNumber(rated)} rated rider-days` : undefined}
          />
          <Stat label="Rider-days" value={l.totals.rider_days} />
        </StatStrip>
      )}

      <Panel
        title="Races"
        description={
          <>
            {l ? `Races in ${l.season} with at least one result in the team's race form, newest first.` : 'Races in the season.'}
            {endsThisSeason && l?.data_ends && <span className={styles.note}> The race form ends on {formatDate(l.data_ends)}.</span>}
            {l && l.totals.unmatched_rows > 0 && (
              <span className={styles.dim}>
                {' '}
                {l.totals.unmatched_rows} results are under names not yet matched to a rider; they show in italics.
              </span>
            )}
          </>
        }
        flush
        footnote="Only the race days staff entered in the form are here, not the full race calendar. Best result is the best stage or race placing by one of our riders. UCI points include points for the final GC. The DS rates each rider's day as below, meeting or above expectations. Some race names lost their accents in the database (e.g. Crit?rium)."
      >
        <DataState
          status={list.status}
          height={360}
          emptyTitle="No race results for this season"
          emptyText="The race form in the database runs from Jan 2022 to Feb 2025."
          errorText={list.error}
          onRetry={list.retry}
        >
          {l && (
            <DataTable
              caption={`Races in ${l.season}`}
              columns={columns(l.season)}
              rows={l.races}
              getRowKey={(r) => r.slug}
              initialSort={{ key: 'start', direction: 'desc' }}
            />
          )}
        </DataState>
      </Panel>
    </div>
  )
}
