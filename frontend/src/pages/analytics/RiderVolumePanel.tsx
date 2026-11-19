import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router'
import type { Rider, RidersResponse } from '../../api'
import { Chart } from '../../charts/Chart'
import { useChartTokens } from '../../charts/theme'
import { DataState, Panel } from '../../components'
import { plural } from '../../lib/format'
import type { ApiState } from '../../lib/useApi'
import { MEASURES, rankRiders, riderVolumeHeight, riderVolumeOption, riderVolumeSummary, type Measure } from './training'
import styles from './AnalyticsPage.module.css'

type Props = {
  season: number
  measure: Measure
  /** The season's riders on the chosen team. */
  riders: Rider[]
  /** The load the riders came from, for its loading and error states. */
  state: ApiState<RidersResponse>
  /** The Riders page for the same season and team: the table behind this chart. */
  ridersLink: string
}

/** Each rider's training volume in the season, ranked. A bar opens the rider. */
export function RiderVolumePanel({ season, measure, riders, state, ridersLink }: Props) {
  const tokens = useChartTokens()
  const navigate = useNavigate()
  const ranked = useMemo(() => rankRiders(riders, measure), [riders, measure])
  const option = useMemo(() => riderVolumeOption(ranked, measure, tokens), [ranked, measure, tokens])
  const events = useMemo(
    () => ({
      click: (params: unknown) => {
        const rider = ranked[(params as { dataIndex?: number }).dataIndex ?? -1]
        if (rider) navigate(`/riders/${rider.id}?season=${season}`)
      },
    }),
    [ranked, navigate, season],
  )
  const m = MEASURES[measure]
  const without = riders.length - ranked.length
  const height = riderVolumeHeight(Math.max(ranked.length, 6))

  return (
    <Panel
      title="Rider training volume"
      description={
        <>
          {m.label}
          {m.unit ? ` (${m.unit})` : ''} per rider in {season}, most first. Select a bar to open the rider.
          {state.status === 'ready' && without > 0 && ranked.length > 0 && (
            <span className={styles.note}> {plural(without, 'rider')} with no {measure === 'tss' ? 'TSS' : 'hours'} recorded are not shown.</span>
          )}
        </>
      }
      actions={
        <Link to={ridersLink} className={styles.more}>
          Open riders
        </Link>
      }
      footnote="All rides in the calendar year count, races included. The Riders page has the same numbers as a table, with every rider."
    >
      <DataState
        status={state.status === 'ready' && ranked.length === 0 ? 'empty' : state.status}
        height={height}
        emptyTitle={riders.length ? `No rides in ${season}` : 'No riders for this filter'}
        emptyText={riders.length ? 'No rides are recorded for these riders this season.' : 'Try All, or another season.'}
        errorText={state.error}
        onRetry={state.retry}
      >
        <Chart option={option} height={height} events={events} summary={riderVolumeSummary(ranked, measure)} />
      </DataState>
    </Panel>
  )
}
