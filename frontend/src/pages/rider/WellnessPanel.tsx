import { useMemo } from 'react'
import { getWellness } from '../../api'
import { Chart } from '../../charts/Chart'
import { useChartTokens } from '../../charts/theme'
import { DataState, Panel, Stat, StatStrip } from '../../components'
import { formatDate, formatNumber } from '../../lib/format'
import { useApi } from '../../lib/useApi'
import { hrvUnit, wellnessHeight, wellnessOption, wellnessRows, wellnessSummary } from './wellness'
import styles from './RiderPage.module.css'

const onDays = (days: number, of: number) => `On ${formatNumber(days)} of ${formatNumber(of)} days`

/** Daily wellness readings from TrainingPeaks (HRV, resting heart rate, sleep, weight). */
export function WellnessPanel({ riderId, season }: { riderId: number; season: number }) {
  const tokens = useChartTokens()
  const wellness = useApi(`wellness:${riderId}:${season}`, (signal) => getWellness(riderId, season, signal), (w) => w.days.length === 0)
  const w = wellness.data
  const rows = useMemo(() => (w ? wellnessRows(w) : []), [w])
  const option = useMemo(() => (w && rows.length ? wellnessOption(w, rows, tokens) : null), [w, rows, tokens])

  const notes: string[] = []
  if (w && w.measures.hrv.days > 0)
    notes.push(
      `HRV apps use different scales, so compare a rider's HRV with their own, not with other riders${
        w.hrv_other_scale_dropped ? `; ${w.hrv_other_scale_dropped} readings on another app's scale are left out` : ''
      }.`,
    )
  const missing = w ? (['hrv', 'resting_hr', 'sleep_hours', 'weight_kg'] as const).filter((k) => w.measures[k].days === 0) : []
  const names = { hrv: 'HRV', resting_hr: 'resting heart rate', sleep_hours: 'sleep', weight_kg: 'weight' }

  return (
    <Panel
      title="Wellness"
      description={
        <>
          Daily readings from the rider's devices in {season}: a dot per reading, the line is the 7-day average.
          {missing.length > 0 && w && w.days.length > 0 && <span className={styles.note}> No {missing.map((k) => names[k]).join(', ')} this season.</span>}
          {notes.map((n) => (
            <span key={n} className={styles.muted}> {n}</span>
          ))}
        </>
      }
      footnote="Several readings on one day are averaged. Impossible values (e.g. a resting heart rate above 90) are left out. Days without readings stay empty, never zero."
    >
      <DataState
        status={wellness.status}
        height={260}
        emptyTitle={`No wellness readings for ${season}`}
        emptyText="Wellness data in the database starts in 2021, and not every rider shares it."
        errorText={wellness.error}
        onRetry={wellness.retry}
      >
        {w && option && (
          <div className={styles.loadBody}>
            <StatStrip label={`Wellness in ${season}, typical values`}>
              <Stat label={`HRV, typical`} value={w.measures.hrv.median} unit={hrvUnit(w)} hint={onDays(w.measures.hrv.days, w.season_days)} />
              <Stat label="Resting heart rate, typical" value={w.measures.resting_hr.median} unit="bpm" hint={onDays(w.measures.resting_hr.days, w.season_days)} />
              <Stat label="Sleep, typical" value={w.measures.sleep_hours.median} decimals={1} unit="h" hint={onDays(w.measures.sleep_hours.days, w.season_days)} />
              <Stat
                label="Weight, latest"
                value={w.latest_weight?.kg ?? null}
                decimals={1}
                unit="kg"
                hint={w.latest_weight ? `${formatDate(w.latest_weight.date)}, ${w.measures.weight_kg.days} weigh-ins` : undefined}
              />
            </StatStrip>
            <Chart option={option} height={wellnessHeight(rows.length)} summary={wellnessSummary(w, rows)} />
          </div>
        )}
      </DataState>
    </Panel>
  )
}
