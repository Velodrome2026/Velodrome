import { getRiderRaces } from '../../api'
import { DataState, DataTable, Panel, Stat, StatStrip } from '../../components'
import { formatNumber } from '../../lib/format'
import { useApi } from '../../lib/useApi'
import { resultColumns } from '../races/columns'
import { metShare } from '../races/races'
import styles from './RiderPage.module.css'

/** A rider's race days in the season, from the team's race-results form. */
export function RacesPanel({ riderId, season }: { riderId: number; season: number }) {
  const result = useApi(`rider-races:${riderId}:${season}`, (signal) => getRiderRaces(riderId, season, signal), (r) => r.results.length === 0)
  const rs = result.data?.results ?? []
  const placed = rs.filter((r) => r.rank)
  const best = placed.length ? Math.min(...placed.map((r) => r.rank!)) : null
  const rated = rs.filter((r) => r.ds_score !== null)
  const ds = rated.length ? rated.reduce((s, r) => s + r.ds_score!, 0) / rated.length : null
  const expectations = { Below: 0, Met: 0, Above: 0 }
  for (const r of rs) if (r.ds_expectations) expectations[r.ds_expectations] += 1
  const met = metShare(expectations)
  const races = new Set(rs.map((r) => r.slug)).size

  return (
    <Panel
      title="Races"
      description={`Race days in ${season} from the team's race form, newest first. Open a race for the whole team's results.`}
      flush
      footnote="Only race days staff entered in the form are here, not every race the rider started. DS rating: the DS's average 0–5 rating for fitness, race IQ, health and attitude; own rating: the rider's own average."
    >
      <DataState
        status={result.status}
        height={200}
        emptyTitle={`No race results for ${season}`}
        emptyText="The race form in the database runs from Jan 2022 to Feb 2025, and holds only the days staff entered."
        errorText={result.error}
        onRetry={result.retry}
      >
        <div className={styles.flushPad}>
          <StatStrip label={`Races in ${season}`}>
            <Stat label="Race days" value={rs.length} hint={`in ${races} ${races === 1 ? 'race' : 'races'}`} />
            <Stat label="Best result" value={best} hint={placed.length ? `${placed.filter((r) => r.rank! <= 10).length} top-10 days` : undefined} />
            <Stat label="DS rating, average" value={ds} decimals={1} unit="/ 5" hint={rated.length ? `${formatNumber(rated.length)} days rated` : undefined} />
            <Stat label="DS: met expectations" value={met} text={met === null ? undefined : `${Math.round(met * 100)}%`} />
          </StatStrip>
        </div>
        <DataTable
          caption={`Race days in ${season}`}
          columns={resultColumns({ race: true })}
          rows={rs}
          getRowKey={(r) => `${r.date}-${r.slug}`}
          initialSort={{ key: 'date', direction: 'desc' }}
          maxHeight="480px"
        />
      </DataState>
    </Panel>
  )
}
