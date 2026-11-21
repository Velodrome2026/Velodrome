import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router'
import { getPowerCurve, type CurvePoint, type PowerCurve } from '../../api'
import { Chart, type ChartEvents } from '../../charts/Chart'
import { useChartTokens } from '../../charts/theme'
import { DataState, DataTable, Panel, SegmentedControl, type Column } from '../../components'
import { formatDate, formatNumber } from '../../lib/format'
import { useApi } from '../../lib/useApi'
import { DURATIONS, durationLabel, powerCurveOption, powerCurveSummary, valueOf, type PowerUnit } from './powerCurve'
import styles from './RiderPage.module.css'

const UNITS: { value: PowerUnit; label: string }[] = [
  { value: 'wkg', label: 'W/kg' },
  { value: 'w', label: 'Watts' },
]

type Props = {
  riderId: number
  season: number
  unit: PowerUnit
  onUnit: (unit: PowerUnit) => void
}

function bestColumns(riderId: number, data: PowerCurve, unit: PowerUnit): Column<CurvePoint>[] {
  const team = new Map(data.team.map((b) => [b.seconds, b]))
  const before = new Map((data.previous?.points ?? []).map((p) => [p.seconds, p]))
  const columns: Column<CurvePoint>[] = [
    { key: 'duration', header: 'Duration', value: (p) => p.seconds, render: (p) => durationLabel(p.seconds), sortable: false },
    {
      key: 'best',
      header: 'Best',
      unit: unit === 'wkg' ? 'W/kg' : 'W',
      value: (p) => valueOf(p, unit),
      numeric: true,
      sortable: false,
      render: (p) => formatNumber(valueOf(p, unit), unit === 'wkg' ? 2 : 0),
    },
  ]
  if (data.previous) {
    columns.push({
      key: 'change',
      header: `vs ${data.previous.season}`,
      value: (p) => p.seconds,
      numeric: true,
      sortable: false,
      render: (p) => {
        const a = valueOf(p, unit)
        const b = valueOf(before.get(p.seconds), unit)
        if (a === null || b === null || b === 0) return <span className={styles.muted}>–</span>
        const change = (100 * (a - b)) / b
        const text = `${change > 0 ? '+' : change < 0 ? '−' : ''}${formatNumber(Math.abs(change), 0)}%`
        return <span className={change > 0 ? styles.up : change < 0 ? styles.down : undefined}>{text}</span>
      },
    })
  }
  if (unit === 'wkg' && data.team.length) {
    columns.push({
      key: 'team',
      header: 'Team middle half',
      value: (p) => p.seconds,
      numeric: true,
      sortable: false,
      render: (p) => {
        const b = team.get(p.seconds)
        return b ? `${formatNumber(b.p25_wkg, 2)}–${formatNumber(b.p75_wkg, 2)}` : <span className={styles.muted}>–</span>
      },
    })
  }
  columns.push({
    key: 'date',
    header: 'Set on',
    value: (p) => p.date,
    sortable: false,
    render: (p) => <Link to={`/riders/${riderId}/rides/${p.ride_id}`}>{formatDate(p.date)}</Link>,
  })
  return columns
}

/** A season's best power per duration, against the season before and the team. */
export function PowerCurvePanel({ riderId, season, unit, onUnit }: Props) {
  const tokens = useChartTokens()
  const navigate = useNavigate()
  const curve = useApi(`curve:${riderId}:${season}`, (signal) => getPowerCurve(riderId, season, signal))
  const data = curve.data

  const option = useMemo(() => (data && data.season.points.length ? powerCurveOption(data, unit, tokens) : null), [data, unit, tokens])
  const columns = useMemo(() => (data ? bestColumns(riderId, data, unit) : []), [data, unit, riderId])

  // Clicking a point on the rider's line opens the ride where that best was set.
  const events: ChartEvents = useMemo(
    () => ({
      click: (params) => {
        const p = params as { seriesName?: string; dataIndex?: number }
        if (!data || p.seriesName !== String(data.season.season) || p.dataIndex === undefined) return
        const point = data.season.points.find((x) => x.seconds === DURATIONS[p.dataIndex!])
        if (point) navigate(`/riders/${riderId}/rides/${point.ride_id}`)
      },
    }),
    [data, navigate, riderId],
  )

  const s = data?.season
  const share = s && s.rides ? s.rides_with_power / s.rides : 0
  const thin = s && s.points.length > 0 && share < 0.3
  const profileWeights = s?.points.filter((p) => p.weight_source === 'profile').length ?? 0

  const notes: string[] = []
  if (thin && s) notes.push(`Only ${s.rides_with_power} of ${s.rides} rides in ${season} have power data, so these may not be the rider's real bests.`)
  if (unit === 'wkg' && profileWeights > 0)
    notes.push(
      profileWeights === s!.points.length
        ? 'No measured weight near these rides or in the year before them: W/kg uses the profile weight.'
        : `${profileWeights} of ${s!.points.length} bests use the profile weight (no measured weight near the ride or in the year before it).`,
    )

  // A season without a curve: one message, not an empty chart beside an empty table.
  if (curve.status !== 'ready' || !s?.points.length) {
    return (
      <Panel title="Power curve">
        <DataState
          status={curve.status === 'ready' ? 'empty' : curve.status}
          height={220}
          emptyTitle={`No power curve for ${season}`}
          emptyText={
            s && s.rides
              ? `None of the ${formatNumber(s.rides)} rides in ${season} have best-power values. Power curves are filled from 2022; 2019–2021 have few or none.`
              : 'No rides this season.'
          }
          errorText={curve.error}
          onRetry={curve.retry}
        >
          {null}
        </DataState>
      </Panel>
    )
  }

  return (
    <div className={styles.curveColumns}>
      <Panel
        title="Power curve"
        description={
          <>
            Best average power for each duration in {season}
            {unit === 'wkg' ? ', per kg of body weight' : ', in watts'}. Click a point to open that ride.
            {notes.map((n) => (
              <span key={n} className={styles.note}> {n}</span>
            ))}
          </>
        }
        actions={<SegmentedControl label="Power unit" options={UNITS} value={unit} onChange={onUnit} />}
        footnote={
          unit === 'wkg'
            ? 'W/kg uses the weigh-in or team body-composition check nearest each ride (within 60 days), else the latest one in the year before the ride, else the ProCyclingStats profile weight. Shaded: the middle half of the team roster this season (25th to 75th percentile of each rider\'s season best).'
            : 'The team range is shown in W/kg only: riders weigh different amounts.'
        }
      >
        {option && data && <Chart option={option} height={460} summary={powerCurveSummary(data, unit)} events={events} />}
      </Panel>

      <Panel title="Season bests" description={`Where each best was set in ${season}`} flush>
        {data && (
          <DataTable
            caption={`Season bests in ${season}, ${unit === 'wkg' ? 'W/kg' : 'watts'}`}
            columns={columns}
            rows={data.season.points}
            getRowKey={(p) => p.seconds}
          />
        )}
      </Panel>
    </div>
  )
}

