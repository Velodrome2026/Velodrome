import { useMemo } from 'react'
import { getWeeklyTraining, type TeamRole } from '../../api'
import { Chart } from '../../charts/Chart'
import { useChartTokens } from '../../charts/theme'
import { DataState, Panel } from '../../components'
import { formatDate, plural } from '../../lib/format'
import { useApi } from '../../lib/useApi'
import { barRowsHeight } from './barRows'
import { MEASURES, weeklyRows, weeklySummary, weeklyTrainingOption, type Measure } from './training'

type Props = {
  season: number
  /** null: both teams. */
  team: TeamRole | null
  measure: Measure
}

/** The team's training per week of the season, and how many riders rode each week. */
export function TeamTrainingPanel({ season, team, measure }: Props) {
  const tokens = useChartTokens()
  const training = useApi(
    `weekly-training:${season}:${team ?? 'all'}`,
    (signal) => getWeeklyTraining(season, team, signal),
    (d) => d.weeks.every((w) => w.rides === 0),
  )
  const data = training.data
  const option = useMemo(() => (data ? weeklyTrainingOption(data.weeks, measure, tokens) : null), [data, measure, tokens])
  const height = barRowsHeight(weeklyRows(data?.weeks ?? [], measure))
  const m = MEASURES[measure]

  return (
    <Panel
      title="Team training per week"
      description={
        `${m.label}${m.unit ? ` (${m.unit})` : ''} ridden by the team in each week of ${season}, and the number of riders who rode.` +
        (data ? ` ${plural(data.riders, 'rider')} on the roster.` : '') +
        (data?.data_ends && data.data_ends < `${season}-12-31` && data.data_ends >= `${season}-01-01` ? ` The data ends on ${formatDate(data.data_ends)}.` : '')
      }
      footnote="Weeks run Monday to Sunday. All rides of the season's roster riders count, races included; each ride is counted once. A week without rides shows as zero; weeks after the last day with data are left out."
    >
      <DataState
        status={training.status}
        height={height}
        emptyTitle={`No rides in ${season}`}
        emptyText="No rides are recorded for these riders this season. Try another season."
        errorText={training.error}
        onRetry={training.retry}
      >
        {data && option && <Chart option={option} height={height} summary={weeklySummary(data.weeks, measure)} />}
      </DataState>
    </Panel>
  )
}
