import { useMemo } from 'react'
import { Link } from 'react-router'
import type { RaceList, TeamRole } from '../../api'
import { Chart } from '../../charts/Chart'
import { useChartTokens } from '../../charts/theme'
import { DataState, Panel } from '../../components'
import type { ApiState } from '../../lib/useApi'
import { barRowsHeight } from './barRows'
import { resultRows, resultsOption, noRacesText, resultsSummary, withoutTeamNote, type RaceMonth } from './raceMonths'
import styles from './AnalyticsPage.module.css'

type Props = {
  season: number
  /** null: both teams. */
  team: TeamRole | null
  months: RaceMonth[]
  /** The load the months came from, for its loading, empty and error states. */
  state: ApiState<RaceList>
  /** The Races page for the same season. It has no team filter, so it always lists both teams. */
  racesLink: string
}

/** UCI points, podiums and wins per month of the season. */
export function RaceResultsPanel({ season, team, months, state, racesLink }: Props) {
  const tokens = useChartTokens()
  const option = useMemo(() => resultsOption(months, tokens), [months, tokens])
  const height = barRowsHeight(resultRows(months))
  const note = withoutTeamNote(state.data, team)

  return (
    <Panel
      title="Race results by month"
      description={
        <>
          UCI points, podiums and wins in {season}, by the month each race started.
          {note && <span className={styles.note}> {note}</span>}
        </>
      }
      actions={
        <Link to={racesLink} className={styles.more}>
          {team ? 'Open races (both teams)' : 'Open races'}
        </Link>
      }
      footnote="From the team's race form: only the race days staff entered, not the full calendar. A stage race counts whole in the month it starts. UCI points include points for the final GC. A win is also a podium."
    >
      <DataState
        status={state.status}
        height={height}
        emptyTitle={`No race results for ${season}`}
        emptyText={noRacesText(state.data, season)}
        errorText={state.error}
        onRetry={state.retry}
      >
        <Chart option={option} height={height} summary={resultsSummary(months)} />
      </DataState>
    </Panel>
  )
}
