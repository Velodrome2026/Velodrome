import type { RaceResult } from '../../api'
import type { Column } from '../../components'
import { formatDate, formatGap, formatNumber } from '../../lib/format'
import { Expectation, Placing, RaceLink, RiderLink } from './results'
import styles from './Races.module.css'

const best = (r: RaceResult, seconds: number) => r.best.find((b) => b.seconds === seconds)?.wkg ?? null
const placingValue = (r: RaceResult) => r.rank ?? (r.status === 'F' || !r.status ? 9998 : 9999)

/** Columns for race-day results: on a race page (show rider) or a rider page (show race). */
export function resultColumns(show: { rider?: boolean; race?: boolean; stage?: boolean }): Column<RaceResult>[] {
  const list: Column<RaceResult>[] = [{ key: 'date', header: 'Date', value: (r) => r.date, render: (r) => formatDate(r.date), width: '110px' }]
  if (show.race)
    list.push({
      key: 'race',
      header: 'Race',
      value: (r) => r.race,
      render: (r) => (
        <span className={styles.wrap}>
          <RaceLink season={Number(r.date.slice(0, 4))} slug={r.slug} name={r.race} />
          {r.stage && <span className={styles.dim}>, {r.stage}</span>}
        </span>
      ),
    })
  if (show.stage) list.push({ key: 'stage', header: 'Stage', value: (r) => r.stage_number ?? -1, render: (r) => r.stage ?? 'One day' })
  if (show.rider) list.push({ key: 'rider', header: 'Rider', value: (r) => r.rider_name, render: (r) => <RiderLink id={r.rider_id} name={r.rider_name} /> })
  list.push(
    { key: 'rank', header: 'Result', value: placingValue, numeric: true, render: (r) => <Placing r={r} /> },
    { key: 'gap', header: 'Gap', value: (r) => r.gap_s, numeric: true, render: (r) => (r.rank ? formatGap(r.gap_s) : '–') },
    { key: 'gc', header: 'GC', value: (r) => r.gc_rank, numeric: true, render: (r) => formatNumber(r.gc_rank) },
    { key: 'ds', header: 'DS rating', unit: '/ 5', value: (r) => r.ds_score, numeric: true, render: (r) => formatNumber(r.ds_score, 1) },
    { key: 'exp', header: 'Expectations', value: (r) => r.ds_expectations, render: (r) => <Expectation value={r.ds_expectations} /> },
    { key: 'self', header: 'Own rating', unit: '/ 5', value: (r) => r.self_score, numeric: true, render: (r) => formatNumber(r.self_score, 1) },
    { key: 'np', header: 'NP', unit: 'W', value: (r) => r.normalized_power, numeric: true, render: (r) => formatNumber(r.normalized_power) },
    { key: 'tss', header: 'TSS', value: (r) => r.tss, numeric: true, render: (r) => formatNumber(r.tss) },
    { key: 'w5', header: 'Best 5 min', unit: 'W/kg', value: (r) => best(r, 300), numeric: true, render: (r) => formatNumber(best(r, 300), 2) },
    { key: 'w20', header: 'Best 20 min', unit: 'W/kg', value: (r) => best(r, 1200), numeric: true, render: (r) => formatNumber(best(r, 1200), 2) },
  )
  return list
}
