import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { getDataQuality, type DataQuality, type DataSource, type DoubleUpload, type FormName } from '../../api'
import { Badge, DataState, DataTable, Panel, Stat, StatStrip, type Column } from '../../components'
import { formatDate, formatNumber } from '../../lib/format'
import { useApi } from '../../lib/useApi'
import styles from './DataQualityPage.module.css'

/** Table names in rider_names.csv -> what people call them. */
const FORM_LABELS: Record<string, string> = {
  responses: 'Questionnaire',
  coach_responses: 'Coach ratings',
  illnesses: 'Illnesses',
  injuries: 'Injuries',
  crashes: 'Crashes',
  equipments: 'Equipment',
  race_results: 'Races',
  weights: 'Lab tests',
}

const STATUS_LABELS: Record<string, string> = {
  auto: 'Matched (certain)',
  confirmed: 'Confirmed by a person',
  review: 'Waiting for review',
  not_a_rider: 'Team or staff names',
  no_match: 'Not in the database',
}

const dates = (a: string | null, b: string | null) => (a && b && a !== b ? `${formatDate(a)} – ${formatDate(b)}` : formatDate(a ?? b))
const forms = (n: FormName) => n.tables.map((t) => FORM_LABELS[t] ?? t).join(', ')

/** Who can fix a problem and how: one line under a panel's description. */
function Fix({ who, children }: { who: string; children: ReactNode }) {
  return (
    <p className={styles.fix}>
      <Badge tone="info">{who}</Badge> <span>{children}</span>
    </p>
  )
}

const nameColumns = (withSuggestion: boolean): Column<FormName>[] => [
  { key: 'name', header: 'Name as typed', value: (n) => n.name, render: (n) => <span className={styles.typed}>{n.name}</span> },
  ...(withSuggestion
    ? [
        { key: 'suggestion', header: 'Suggested rider', value: (n: FormName) => n.suggestion },
        { key: 'method', header: 'Why', value: (n: FormName) => n.method },
      ]
    : []),
  { key: 'rows', header: 'Form rows', value: (n) => n.rows, numeric: true, render: (n) => formatNumber(n.rows) },
  { key: 'forms', header: 'In', value: forms, render: (n) => <span className={styles.wrap}>{forms(n)}</span> },
  { key: 'dates', header: 'Used', value: (n) => n.first_date, render: (n) => dates(n.first_date, n.last_date) },
]

const doubleColumns: Column<DoubleUpload>[] = [
  { key: 'start', header: 'Start', value: (d) => d.start, render: (d) => formatDate(d.start) },
  { key: 'rider', header: 'Rider', value: (d) => d.rider_name, render: (d) => <Link to={`/riders/${d.rider_id}`} className={styles.link}>{d.rider_name}</Link> },
  {
    key: 'rides',
    header: 'Rides',
    value: (d) => d.first_ride,
    render: (d) => (
      <span className={styles.pair}>
        <Link to={`/riders/${d.rider_id}/rides/${d.first_ride}`} className={styles.link}>{d.first_ride}</Link>
        <Link to={`/riders/${d.rider_id}/rides/${d.second_ride}`} className={styles.link}>{d.second_ride}</Link>
      </span>
    ),
  },
  { key: 'apart', header: 'Starts apart', unit: 'min', value: (d) => d.minutes_apart, numeric: true },
  { key: 'hours', header: 'Ride times', unit: 'h', value: (d) => d.hours, numeric: true, render: (d) => `${formatNumber(d.hours, 2)} / ${formatNumber(d.other_hours, 2)}` },
  { key: 'exact', header: 'Kind', value: (d) => Number(d.exact), render: (d) => (d.exact ? <Badge tone="warning">Exact copy</Badge> : <Badge>Close</Badge>) },
]

/** Sources × seasons, each cell tinted by its share of the source's busiest season. */
function Coverage({ q }: { q: DataQuality }) {
  const cell = (s: DataSource, season: number) => {
    const n = s.per_season[String(season)] ?? 0
    const max = Math.max(...Object.values(s.per_season), 1)
    const tint = n ? Math.round(8 + 32 * (n / max)) : 0
    return (
      <td key={season} className={styles.num} style={tint ? { background: `color-mix(in srgb, var(--chart-scale-high) ${tint}%, transparent)` } : undefined}>
        {n ? formatNumber(n) : <span className={styles.dim}>–</span>}
      </td>
    )
  }
  return (
    <div className={styles.scroll}>
      <table className={styles.coverage}>
        <caption className="visually-hidden">Data per source and season</caption>
        <thead>
          <tr>
            <th scope="col">Source</th>
            {q.seasons.map((s) => (
              <th key={s} scope="col" className={styles.num}>
                {s}
              </th>
            ))}
            <th scope="col">Ends</th>
          </tr>
        </thead>
        <tbody>
          {q.sources.map((s) => (
            <tr key={s.key}>
              <th scope="row">
                {s.label} <span className={styles.dim}>({s.unit})</span>
              </th>
              {q.seasons.map((season) => cell(s, season))}
              <td className={styles.ends}>{formatDate(s.last)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Where the data is, and what's wrong with it, so it can be fixed at the source. */
export function DataQualityPage() {
  const result = useApi('data-quality', (signal) => getDataQuality(signal))
  const q = result.data
  const status = (s: string) => q?.name_summary.find((x) => x.status === s)
  const allRows = q ? q.name_summary.reduce((sum, s) => sum + s.rows, 0) : 0
  const usedRows = (status('auto')?.rows ?? 0) + (status('confirmed')?.rows ?? 0)
  const rides = q?.sources.find((s) => s.key === 'rides')

  return (
    <DataState status={result.status} height={420} errorText={result.error} onRetry={result.retry}>
      {q && (
        <div className={styles.page}>
          <StatStrip label="Data quality in numbers">
            <Stat label="Rides end" value={null} text={formatDate(rides?.last)} hint="TrainingPeaks data in this copy" />
            <Stat label="Form rows linked to a rider" value={allRows ? usedRows / allRows : null} text={allRows ? `${Math.round((100 * usedRows) / allRows)}%` : undefined} hint={`${formatNumber(usedRows)} of ${formatNumber(allRows)}`} />
            <Stat label="Names to review" value={q.names_to_review.length} hint={`${q.roster_gaps.length} more look like roster gaps`} />
            <Stat label="Names not in the database" value={q.names_unmatched.length} hint={`${formatNumber(status('no_match')?.rows ?? 0)} form rows`} />
            <Stat label="Rides uploaded twice" value={q.double_uploads_total} hint="likely pairs, all seasons" />
          </StatStrip>

          <Panel
            title="What's in the database"
            description="How much data each source has per season, and its last date. Darker cells: a source's busier seasons. An empty cell means no data, not zero activity."
            flush
            footnote="Rides are every rider's TrainingPeaks rides in the database, including seasons before they joined the team; each ride counts once and plans never ridden are left out. Heart rate counts ride summaries only; for 2023–2024 the app takes heart rate from the minute data instead. Wellness counts rider-days with any device reading. Team forms count rows as stored."
          >
            <Coverage q={q} />
          </Panel>

          <Panel
            title="Team-form names"
            description="The team forms name riders as typed text. The app links a name to a rider only when the match is certain or a person confirmed it."
            footnote="Names waiting for review are left out of the rider pages until confirmed. The suggestion and the reason come from the matching tool (python -m velodrome.data.match_names)."
          >
            <div className={styles.stack}>
              <ul className={styles.statusList}>
                {q.name_summary.map((s) => (
                  <li key={s.status}>
                    <strong>{formatNumber(s.names)}</strong> {STATUS_LABELS[s.status] ?? s.status}
                    <span className={styles.dim}> ({formatNumber(s.rows)} rows)</span>
                  </li>
                ))}
              </ul>
              <Fix who="Name reviewer">
                Confirm or correct each suggestion in src/velodrome/data/rider_names.csv (about 15 minutes, see docs/data/rider-names.md).
              </Fix>
              <h3 className={styles.subhead}>Waiting for review ({q.names_to_review.length})</h3>
              <DataTable caption="Names waiting for review" columns={nameColumns(true)} rows={q.names_to_review} getRowKey={(n) => n.name} initialSort={{ key: 'rows', direction: 'desc' }} maxHeight="420px" />
              <h3 className={styles.subhead}>Not in the database ({q.names_unmatched.length})</h3>
              <p className={styles.text}>Mostly development riders from 2022–2025 who have no row in the riders table, so their form data can't be linked yet.</p>
              <Fix who="Roster owner">Add these riders through the roster update, then run the matching tool again.</Fix>
              <DataTable caption="Names not in the database" columns={nameColumns(false)} rows={q.names_unmatched} getRowKey={(n) => n.name} initialSort={{ key: 'rows', direction: 'desc' }} maxHeight="420px" />
            </div>
          </Panel>

          <Panel
            title="Roster gaps"
            description="Riders the database knows, with team-form data, but on none of our rosters (for example a rider who joined mid-season, or the 2025 signings). Their seasons don't count as team seasons."
          >
            <div className={styles.stack}>
              <Fix who="Roster owner">Add the missing roster rows; the rider pages and team lists then include them.</Fix>
              <DataTable caption="Roster gaps" columns={nameColumns(true).filter((c) => c.key !== 'method')} rows={q.roster_gaps} getRowKey={(n) => n.name} initialSort={{ key: 'rows', direction: 'desc' }} />
            </div>
          </Panel>

          <Panel
            title="Rides uploaded twice"
            description={`The same ride stored under two TrainingPeaks ids: same rider, starts at most 15 minutes apart, ride times within 10%. ${formatNumber(q.double_uploads_total)} likely pairs; exact copies have the same start, time and distance. The app still counts both.`}
            footnote={`Pairs per season: ${Object.entries(q.double_uploads_per_season).map(([s, n]) => `${s}: ${n}`).join(', ')}. The table shows the latest ${q.double_uploads_latest.length}.`}
          >
            <div className={styles.stack}>
              <Fix who="Team decision">
                Decide whether the app should drop exact copies ({formatNumber(q.double_uploads_exact)} of the {formatNumber(q.double_uploads_total)} pairs). Close pairs need a look: some may be two real rides.
              </Fix>
              <DataTable caption="Latest rides uploaded twice" columns={doubleColumns} rows={q.double_uploads_latest} getRowKey={(d) => `${d.first_ride}-${d.second_ride}`} initialSort={{ key: 'start', direction: 'desc' }} maxHeight="420px" />
            </div>
          </Panel>

          <Panel
            title="Values the cleaning rules leave out"
            description="Impossible or duplicated values in the ride tables, counted over all rides in the database, and what the app does with each."
            flush
            footnote="The rules are in src/velodrome/data/rules.py. Nothing is changed in the database: values are left out when they are read."
          >
            <DataTable
              caption="Cleaning rules"
              columns={[
                { key: 'rule', header: 'Rule', value: (r) => r.rule, render: (r) => <span className={styles.wrap}>{r.rule}</span> },
                { key: 'rows', header: 'Rows', value: (r) => r.rows, numeric: true, render: (r) => formatNumber(r.rows) },
                { key: 'action', header: 'What the app does', value: (r) => r.action, render: (r) => <span className={styles.wrap}>{r.action}</span> },
              ]}
              rows={q.cleaning}
              getRowKey={(r) => r.rule}
              initialSort={{ key: 'rows', direction: 'desc' }}
            />
          </Panel>

          <div className={styles.columns}>
            <Panel
              title="Riders stored twice"
              description="Riders with two ids in the riders table (same name and birth date). The app reads them as one rider."
            >
              <ul className={styles.plainList}>
                {q.duplicate_riders.map((d) => (
                  <li key={d.other_id}>
                    <Link to={`/riders/${d.rider_id}`} className={styles.link}>{d.name}</Link>
                    <span className={styles.dim}> {d.other_id} → {d.rider_id}</span>
                  </li>
                ))}
              </ul>
              <Fix who="Database owner">Merge each pair into one rider during the migration to the new schema.</Fix>
            </Panel>
            <Panel
              title="Race names that lost accents"
              description="Letters like é and ò were stored as ? when the race form was imported. Names show as stored."
            >
              <ul className={styles.plainList}>
                {q.race_names_lost_accents.map((a) => (
                  <li key={a.name}>
                    {a.name} <span className={styles.dim}>({a.rows})</span>
                  </li>
                ))}
              </ul>
              <Fix who="Database owner">Re-import the race form with UTF-8 (NVARCHAR columns), or fix the names in a migration.</Fix>
            </Panel>
          </div>

          <p className={styles.generated}>
            Checked {new Date(q.generated).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}; refreshed every 10 minutes.
          </p>
        </div>
      )}
    </DataState>
  )
}
