import { useCallback, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { Link, useParams } from 'react-router'
import { getRide, type BestPower, type RidePoint } from '../../api'
import { Chart, type ChartEvents } from '../../charts/Chart'
import { useChartTokens } from '../../charts/theme'
import { Badge, DataState, DataTable, EmptyState, Panel, Stat, StatStrip, type Column } from '../../components'
import { usePageTitle } from '../../layout/pageTitle'
import { formatDate, formatDuration, formatNumber } from '../../lib/format'
import { useApi } from '../../lib/useApi'
import { clock, presentChannels, stackHeight, stackOption, stackSummary, CHANNELS } from './charts'
import { RouteTrace } from './RouteTrace'
import styles from './RidePage.module.css'

type ChartInstance = { dispatchAction: (action: { type: string; [key: string]: unknown }) => void }

const durationLabel = (s: number) => (s < 60 ? `${s} s` : s < 3600 ? `${s / 60} min` : `${s / 3600} h`)

const BEST_COLUMNS: Column<BestPower>[] = [
  { key: 'duration', header: 'Duration', value: (b) => b.seconds, render: (b) => durationLabel(b.seconds), sortable: false },
  { key: 'watts', header: 'Best power', unit: 'W', value: (b) => b.watts, numeric: true, sortable: false },
]

const MINUTE_COLUMNS: Column<RidePoint & { index: number }>[] = [
  { key: 'time', header: 'Time', value: (p) => p.minute, render: (p) => clock(p.minute) },
  { key: 'km', header: 'Distance', unit: 'km', value: (p) => p.distance_km, numeric: true, render: (p) => formatNumber(p.distance_km, 1) },
  ...CHANNELS.map((c) => ({
    key: c.key,
    header: c.label,
    unit: c.unit,
    numeric: true,
    value: (p: RidePoint) => p[c.key],
    render: (p: RidePoint) => formatNumber(p[c.key], c.decimals),
  })),
]

/** One ride: its numbers, every minute on shared charts, its route and its best power. */
export function RidePage() {
  const { riderId, rideId } = useParams()
  const id = Number(rideId)
  const tokens = useChartTokens()
  const ride = useApi(Number.isFinite(id) ? `ride:${id}` : null, (signal) => getRide(id, signal))

  const d = ride.data
  const season = d ? new Date(d.start).getFullYear() : undefined
  usePageTitle(
    d
      ? {
          title: d.title ?? `Ride on ${formatDate(d.start)}`,
          back: { to: `/riders/${d.rider_id}?season=${season}`, label: d.rider_name },
        }
      : null,
  )

  // The minute being looked at, shared by the charts and the route.
  const [active, setActive] = useState<number | null>(null)
  const chartRef = useRef<ChartInstance | null>(null)
  const onReady = useCallback((chart: ChartInstance | null) => {
    chartRef.current = chart
  }, [])

  const points = useMemo(() => d?.points ?? [], [d])
  const channels = useMemo(() => presentChannels(points), [points])
  const option = useMemo(() => (points.length ? stackOption(points, channels, tokens) : null), [points, channels, tokens])

  const events: ChartEvents = useMemo(
    () => ({
      updateAxisPointer: (params) => {
        const info = (params as { axesInfo?: { value: number }[] }).axesInfo?.[0]
        setActive(info ? Number(info.value) : null)
      },
      globalout: () => setActive(null),
    }),
    [],
  )

  /** Show a minute on the charts (from the route or the keyboard). */
  const showMinute = useCallback(
    (index: number | null) => {
      setActive(index)
      const chart = chartRef.current
      if (!chart) return
      if (index === null) chart.dispatchAction({ type: 'hideTip' })
      else chart.dispatchAction({ type: 'showTip', seriesIndex: 0, dataIndex: index })
    },
    [],
  )

  function onChartKey(event: KeyboardEvent<HTMLDivElement>) {
    if (!points.length) return
    const step = event.shiftKey ? 10 : 1
    const current = active ?? -1
    const next =
      event.key === 'ArrowRight' ? Math.min(current + step, points.length - 1)
      : event.key === 'ArrowLeft' ? Math.max(current === -1 ? 0 : current - step, 0)
      : event.key === 'Home' ? 0
      : event.key === 'End' ? points.length - 1
      : event.key === 'Escape' ? null
      : undefined
    if (next === undefined) return
    event.preventDefault()
    showMinute(next)
  }

  if (ride.status === 'error' && /No ride with this id/.test(ride.error ?? '')) {
    return (
      <EmptyState
        title="No ride with this id"
        height={320}
        action={
          <Link to={riderId ? `/riders/${riderId}` : '/riders'} className={styles.backButton}>
            Back to the rider
          </Link>
        }
      >
        The address may be wrong, or the ride belongs to someone who was never on one of our rosters.
      </EmptyState>
    )
  }
  if (ride.status !== 'ready' || !d) {
    return (
      <DataState status={ride.status} height={420} errorText={ride.error} onRetry={ride.retry}>
        {null}
      </DataState>
    )
  }

  const s = d.summary
  const startTime = new Date(d.start).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  const hasMinutes = points.length > 0
  const missing = CHANNELS.filter((c) => !channels.includes(c)).map((c) => c.label.toLowerCase())

  return (
    <div className={styles.page}>
      <p className={styles.facts}>
        {formatDate(d.start)}
        {startTime !== '00:00' && `, started ${startTime}`}
        {d.is_race && (
          <>
            {' '}
            <Badge tone="info">Race</Badge>
          </>
        )}
      </p>

      <StatStrip label="Ride in numbers">
        <Stat label="Time" value={null} text={s.hours !== null ? formatDuration(s.hours) : undefined} />
        <Stat label="Distance" value={s.distance_km} decimals={1} unit="km" />
        <Stat label="Climbing" value={s.elevation_m} unit="m" />
        <Stat label="TSS" value={s.tss} hint={s.intensity_factor !== null ? `IF ${formatNumber(s.intensity_factor, 2)}` : undefined} />
        <Stat label="Avg power" value={s.avg_power} unit="W" hint={s.normalized_power !== null ? `NP ${formatNumber(s.normalized_power)} W` : undefined} />
        <Stat label="Avg heart rate" value={s.avg_hr} unit="bpm" hint={s.avg_hr_source === 'minutes' ? 'From the minute data' : undefined} />
      </StatStrip>

      {hasMinutes && option ? (
        <Panel
          title="Through the ride"
          description={
            <>
              Every minute, on one time line. Point at any chart, or the route, to see that minute everywhere.
              {missing.length > 0 && <span className={styles.note}> Not recorded: {missing.join(', ')}.</span>}
            </>
          }
          footnote="Time on the charts counts from the start, stops included, so it can run longer than the ride time. Keyboard: focus the charts, then ← → to step a minute (Shift for 10), Home and End for the start and finish. Drag the slider under the charts to zoom."
        >
          <div className={styles.chartFocus} role="group" tabIndex={0} onKeyDown={onChartKey} aria-label="Ride charts. Use the arrow keys to step through the minutes.">
            <Chart
              option={option}
              height={stackHeight(channels.length)}
              summary={stackSummary(points, channels)}
              events={events}
              onReady={onReady}
            />
          </div>
          <p className={styles.live} aria-live="polite">
            {active !== null && points[active] ? `${clock(points[active].minute)}${points[active].distance_km !== null ? `, ${formatNumber(points[active].distance_km, 1)} km` : ''}` : ''}
          </p>
        </Panel>
      ) : (
        <Panel title="Through the ride">
          <EmptyState title="No minute-by-minute data for this ride" height={160}>
            Minute data exists for rides from 2023 and 2024 only. The numbers above come from the ride summary.
          </EmptyState>
        </Panel>
      )}

      <div className={styles.columns}>
        {hasMinutes && (
          <Panel
            title="Route"
            description="The GPS track, without a map."
            footnote={d.route_ends_hidden ? 'The first and last kilometre are hidden: rides often start and end at home.' : undefined}
          >
            <RouteTrace points={points} activeIndex={active} onHover={showMinute} />
          </Panel>
        )}
        <Panel title="Best power" description="Highest average power over each duration in this ride" flush>
          {d.best_power.length ? (
            <DataTable caption="Best power in this ride" columns={BEST_COLUMNS} rows={d.best_power} getRowKey={(b) => b.seconds} />
          ) : (
            <EmptyState title="No best-power values" height={160}>
              This ride has no power data, or its values were impossible.
            </EmptyState>
          )}
        </Panel>
      </div>

      {hasMinutes && (
        <details className={styles.minutes}>
          <summary>Every minute as a table ({points.length} rows)</summary>
          <DataTable
            caption="Minute-by-minute data"
            columns={MINUTE_COLUMNS.filter((c) => !CHANNELS.some((ch) => ch.key === c.key) || channels.some((ch) => ch.key === c.key))}
            rows={points.map((p, index) => ({ ...p, index }))}
            getRowKey={(p) => p.index}
            initialSort={{ key: 'time', direction: 'asc' }}
            maxHeight="480px"
          />
        </details>
      )}
    </div>
  )
}
