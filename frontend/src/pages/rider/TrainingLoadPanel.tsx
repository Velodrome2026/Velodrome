import { useMemo } from 'react'
import { getTrainingLoad, type FormZone } from '../../api'
import { Chart } from '../../charts/Chart'
import { useChartTokens } from '../../charts/theme'
import { Badge, DataState, Panel, Stat, StatStrip, type BadgeTone } from '../../components'
import { formatDate, formatNumber } from '../../lib/format'
import { useApi } from '../../lib/useApi'
import { LOAD_HEIGHT, ZONES, loadSummary, trainingLoadOption, zoneColor, zoneOf } from './trainingLoad'
import styles from './RiderPage.module.css'

const ZONE_TONE: Record<FormZone, BadgeTone> = {
  very_tired: 'danger',
  building: 'success',
  neutral: 'neutral',
  fresh: 'info',
  losing_fitness: 'warning',
}

/** Fitness, fatigue and form through a season, from daily TSS. */
export function TrainingLoadPanel({ riderId, season }: { riderId: number; season: number }) {
  const tokens = useChartTokens()
  const load = useApi(`load:${riderId}:${season}`, (signal) => getTrainingLoad(riderId, season, signal), (d) => !d.summary)
  const data = load.data
  const s = data?.summary
  const option = useMemo(() => (data?.days.length ? trainingLoadOption(data.days, tokens) : null), [data, tokens])

  const notes: string[] = []
  if (s && s.warm_up_rides === 0) notes.push('No rides in the 120 days before the season, so fitness builds from zero in January.')
  if (s && s.estimated_rides > 0)
    notes.push(`TSS estimated for ${s.estimated_rides} ${s.estimated_rides === 1 ? 'ride' : 'rides'} from ride time (no TSS recorded).`)
  const endOfSeason = s && s.last_day.endsWith('-12-31')

  return (
    <Panel
      title="Training load"
      description={
        <>
          Fitness, fatigue and form in {season}, all in TSS per day.
          {s && !endOfSeason && ` The data ends on ${formatDate(s.last_day)}.`}
          {notes.map((n) => (
            <span key={n} className={styles.note}> {n}</span>
          ))}
        </>
      }
      footnote="Fitness is the 42-day weighted average of daily TSS, fatigue the 7-day one; form is yesterday's fitness minus yesterday's fatigue. Days without rides count as 0 TSS. Zones are TrainingPeaks' usual bands."
    >
      <DataState
        status={load.status}
        height={LOAD_HEIGHT}
        emptyTitle={`No training load for ${season}`}
        emptyText="No rides this season."
        errorText={load.error}
        onRetry={load.retry}
      >
        {s && data && option && (
          <div className={styles.loadBody}>
            <StatStrip label={`Training load on ${formatDate(s.last_day)}`}>
              <Stat
                label="Fitness"
                metric="fitness"
                value={Math.round(s.fitness)}
                delta={{ value: Math.round(s.ramp_7d), period: 'in 7 days', better: 'neither' }}
                hint={endOfSeason ? 'At season end' : `On ${formatDate(s.last_day)}`}
              />
              <Stat label="Fatigue" metric="fatigue" value={Math.round(s.fatigue)} />
              <Stat
                label="Form"
                metric="form"
                value={Math.round(s.form)}
                hint={<Badge tone={ZONE_TONE[s.form_zone]}>{zoneOf(s.form_zone).label}</Badge>}
              />
              <Stat
                label="Peak fitness"
                value={s.peak ? Math.round(s.peak.fitness) : null}
                hint={s.peak ? formatDate(s.peak.date) : undefined}
              />
            </StatStrip>

            <Chart option={option} height={LOAD_HEIGHT} summary={loadSummary(data.days)} />

            <ul className={styles.zoneList} aria-label={`Days in each form zone, ${season}`}>
              {ZONES.map((z) => (
                <li key={z.key} title={z.meaning}>
                  <span className={styles.zoneSwatch} style={{ background: zoneColor(z.key, tokens) }} aria-hidden="true" />
                  <span>{z.label}</span>
                  <strong className="num">{formatNumber(s.zone_days[z.key])}</strong>
                  <span className={styles.muted}>{s.zone_days[z.key] === 1 ? 'day' : 'days'}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </DataState>
    </Panel>
  )
}
