import { useMemo } from 'react'
import type { RaceList, TeamRole } from '../../api'
import { Chart } from '../../charts/Chart'
import { useChartTokens } from '../../charts/theme'
import { DataState, Panel } from '../../components'
import { formatNumber, formatPercent, plural } from '../../lib/format'
import type { ApiState } from '../../lib/useApi'
import { metShare } from '../races/races'
import { expectationsOption, expectationsSummary, noRacesText, ratedDays, withoutTeamNote, type RaceMonth } from './raceMonths'
import styles from './AnalyticsPage.module.css'

const HEIGHT = 260

type Props = {
  season: number
  /** null: both teams. */
  team: TeamRole | null
  months: RaceMonth[]
  /** The load the months came from, for its loading, empty and error states. */
  state: ApiState<RaceList>
}

/** The DS's verdict on each rider race-day (below, met, above expectations), per month. */
export function ExpectationsPanel({ season, team, months, state }: Props) {
  const tokens = useChartTokens()
  const option = useMemo(() => expectationsOption(months, tokens), [months, tokens])
  const e = state.data?.totals.expectations
  const rated = e ? ratedDays(e) : 0
  const unrated = state.status === 'ready' && rated === 0
  const note = withoutTeamNote(state.data, team)

  return (
    <Panel
      title="DS expectations"
      description={
        <>
          {e && rated > 0
            ? `Rider race-days in ${season} by the DS's verdict: ${formatNumber(e.Above)} above, ${formatNumber(e.Met)} met and ` +
              `${formatNumber(e.Below)} below expectations. ${formatPercent(metShare(e))} of ${plural(rated, 'rated rider-day')} met or beat them.`
            : `Rider race-days in ${season} by the DS's verdict: below, met or above expectations.`}
          {note && <span className={styles.note}> {note}</span>}
        </>
      }
      footnote="The DS rates a rider's race day in the team's race form. Days without a verdict are not counted. A stage race counts whole in the month it starts."
    >
      <DataState
        status={unrated ? 'empty' : state.status}
        height={HEIGHT}
        emptyTitle={unrated ? `No DS verdicts for ${season}` : `No race results for ${season}`}
        emptyText={unrated ? `The race form has results${team ? ' for this team' : ''}, but no day was rated.` : noRacesText(state.data, season)}
        errorText={state.error}
        onRetry={state.retry}
      >
        <Chart option={option} height={HEIGHT} summary={expectationsSummary(months)} />
      </DataState>
    </Panel>
  )
}
