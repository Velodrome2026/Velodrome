import { useMemo } from 'react'
import { getRiderHealth, type HealthEpisode } from '../../api'
import { Chart } from '../../charts/Chart'
import { useChartTokens } from '../../charts/theme'
import { Badge, DataState, DataTable, Panel, Stat, StatStrip } from '../../components'
import type { Column } from '../../components/table'
import { formatDate, formatNumber, plural } from '../../lib/format'
import { useApi } from '../../lib/useApi'
import { KIND_LABELS, KINDS, healthHeight, healthOption, healthSummary } from './health'
import styles from './RiderPage.module.css'

const yesNo = (v: boolean | null) => (v === null ? '–' : v ? 'Yes' : 'No')

const dates = (e: HealthEpisode) =>
  e.start === e.end ? formatDate(e.start) : `${formatDate(e.start)} – ${formatDate(e.end)}`

const COLUMNS: Column<HealthEpisode>[] = [
  { key: 'start', header: 'Dates', value: (e) => e.start, render: dates, width: '200px' },
  {
    key: 'kind',
    header: 'Type',
    value: (e) => e.kind,
    render: (e) => <Badge tone={e.kind === 'equipment' ? 'neutral' : e.kind === 'crash' ? 'warning' : 'danger'}>{KIND_LABELS[e.kind].row}</Badge>,
    width: '120px',
  },
  { key: 'items', header: 'What was reported', value: (e) => e.items.join(', '), render: (e) => <span className={styles.wrapCell}>{e.items.join(', ')}</span> },
  { key: 'reports', header: 'Days reported', value: (e) => e.reports, numeric: true },
  { key: 'peak', header: 'Worst', unit: '/ 10', value: (e) => e.peak, numeric: true, render: (e) => formatNumber(e.peak, 1) },
  { key: 'disrupted', header: 'Training disrupted', value: (e) => (e.disrupted === null ? null : Number(e.disrupted)), render: (e) => yesNo(e.disrupted) },
  { key: 'resolved', header: 'Resolved', value: (e) => (e.resolved === null ? null : Number(e.resolved)), render: (e) => yesNo(e.resolved) },
]

/** Illness, injury, crash and equipment reports (team forms), grouped into episodes. */
export function HealthPanel({ riderId, season }: { riderId: number; season: number }) {
  const tokens = useChartTokens()
  const result = useApi(`health:${riderId}:${season}`, (signal) => getRiderHealth(riderId, season, signal), (h) => h.episodes.length === 0)
  const h = result.data
  const option = useMemo(() => (h && h.episodes.length ? healthOption(h, tokens) : null), [h, tokens])
  const unmatched = h && h.names_used.length === 0
  const asked = h ? h.disruption_asked_from : ''
  const askedLate = h && Number(asked.slice(0, 4)) >= season

  return (
    <Panel
      title="Health"
      description={
        <>
          Illness, injury, crash and equipment reports in {season}. Reports of one type up to two days apart count as one episode.
          {h && h.data_ends && Number(h.data_ends.slice(0, 4)) === season && (
            <span className={styles.note}> The health forms end on {formatDate(h.data_ends)}.</span>
          )}
          {h && h.names_to_review.length > 0 && (
            <span className={styles.muted}> Not used until confirmed in rider_names.csv: {h.names_to_review.join(', ')}.</span>
          )}
        </>
      }
      flush
      footnote="Severity is the rider's own 0–10 score, 10 the worst. The form changed in late 2022: the old form scored 10 as recovered, so those scores are turned around to match. The old form didn't ask whether training was disrupted (–). Crash scores aren't shown: their direction can't be checked. Reports are medical information: share them only with staff."
    >
      <DataState
        status={result.status}
        height={200}
        emptyTitle={unmatched ? "This rider's name in the forms isn't matched yet" : `No health reports for ${season}`}
        emptyText={
          unmatched
            ? 'Team forms name riders as typed text. Confirm the suggested spellings in rider_names.csv (see docs/data/rider-names.md).'
            : `The health forms in the database run from Dec 2021 to ${h?.data_ends ? formatDate(h.data_ends) : 'Oct 2024'}. No report can also mean a healthy season.`
        }
        errorText={result.error}
        onRetry={result.retry}
      >
        {h && option && (
          <>
            <div className={`${styles.loadBody} ${styles.flushPad}`}>
              <StatStrip label={`Health in ${season}`}>
                {KINDS.map((k) => (
                  <Stat
                    key={k}
                    label={KIND_LABELS[k].stat}
                    value={h.counts[k].episodes}
                    hint={k === 'crash' ? undefined : h.counts[k].days ? `${plural(h.counts[k].days, 'day')} reported` : undefined}
                  />
                ))}
                <Stat
                  label="Training disrupted"
                  value={h.days_disrupted}
                  unit="days"
                  hint={askedLate ? `asked from ${formatDate(asked)}` : undefined}
                />
              </StatStrip>
              <div className={styles.scaleKey} aria-hidden="true">
                <span className={styles.keyItem}>
                  Severity: mild <span className={styles.severityBar} /> worst
                </span>
                <span className={styles.keyItem}>
                  <span className={styles.plainSwatch} /> Reported, no score
                </span>
              </div>
              <div className={styles.wideChart}>
                <Chart option={option} height={healthHeight()} summary={healthSummary(h)} />
              </div>
            </div>
            <DataTable
              caption={`Health episodes in ${season}`}
              columns={COLUMNS}
              rows={h.episodes}
              getRowKey={(e) => `${e.kind}-${e.start}`}
              initialSort={{ key: 'start', direction: 'desc' }}
              maxHeight="420px"
            />
          </>
        )}
      </DataState>
    </Panel>
  )
}
