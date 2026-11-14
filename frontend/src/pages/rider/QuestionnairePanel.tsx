import { useMemo } from 'react'
import { getQuestionnaire } from '../../api'
import { Chart } from '../../charts/Chart'
import { useChartTokens } from '../../charts/theme'
import { DataState, Panel, Stat, StatStrip } from '../../components'
import { formatDate, formatNumber, plural } from '../../lib/format'
import { useApi } from '../../lib/useApi'
import { questionnaireHeight, questionnaireOption, questionnaireRows, questionnaireSummary } from './questionnaire'
import styles from './RiderPage.module.css'

/** The 0–10 colour key: red worst, grey 5 (where the slider starts), blue best, and "no answer". */
function ScaleKey() {
  return (
    <div className={styles.scaleKey} aria-hidden="true">
      <span className={styles.keyItem}>
        0 worst <span className={styles.scaleBar} /> 10 best
      </span>
      <span className={styles.keyItem}>
        <span className={styles.noAnswer} /> No answer
      </span>
    </div>
  )
}

/** Daily questionnaire answers and weekly coach ratings (team forms, linked through the name map). */
export function QuestionnairePanel({ riderId, season }: { riderId: number; season: number }) {
  const tokens = useChartTokens()
  const result = useApi(
    `questionnaire:${riderId}:${season}`,
    (signal) => getQuestionnaire(riderId, season, signal),
    (q) => q.answered_days === 0 && q.coach_weeks.length === 0,
  )
  const q = result.data
  const rows = useMemo(() => (q ? questionnaireRows(q) : []), [q])
  const option = useMemo(() => (q && rows.length ? questionnaireOption(q, rows, tokens) : null), [q, rows, tokens])

  const ends = q?.questionnaire_ends
  const endsThisSeason = ends && Number(ends.slice(0, 4)) === season
  const unmatched = q && q.names_used.length === 0

  return (
    <Panel
      title="Questionnaire"
      description={
        <>
          The rider's daily answers in {season}, one column per day, and the coaches' weekly rating.
          {endsThisSeason && ends && <span className={styles.note}> The questionnaire data ends on {formatDate(ends)}.</span>}
          {q && q.names_used.length > 0 && (
            <span className={styles.muted}> Found in the forms as {q.names_used.join(', ')}.</span>
          )}
          {q && q.names_to_review.length > 0 && (
            <span className={styles.muted}>
              {' '}
              Not used until confirmed in rider_names.csv: {q.names_to_review.join(', ')}.
            </span>
          )}
        </>
      }
      footnote="Each question is a 0–10 slider that starts at 5. On every row 10 is the good end: well rested, fresh, good mood, calm. The forms don't store the question wording, so this direction was worked out from the answers; confirm it with the coaches. Training satisfaction left at 0, and a coach rating of 0, count as no answer. Sleep outside 2–14 h is left out."
    >
      <DataState
        status={result.status}
        height={220}
        emptyTitle={unmatched ? "This rider's name in the forms isn't matched yet" : `No questionnaire answers for ${season}`}
        emptyText={
          unmatched
            ? 'Team forms name riders as typed text. Confirm the suggested spellings in rider_names.csv (see docs/data/rider-names.md).'
            : `The questionnaire in the database runs from Dec 2021 to ${ends ? formatDate(ends) : 'Aug 2024'}, coach ratings from Sep 2022 to ${q?.coach_ends ? formatDate(q.coach_ends) : 'Jan 2025'}.`
        }
        errorText={result.error}
        onRetry={result.retry}
      >
        {q && option && (
          <div className={styles.loadBody}>
            <StatStrip label={`Questionnaire in ${season}, typical answers`}>
              <Stat
                label="Answered"
                value={q.answered_days}
                unit="days"
                hint={`of ${formatNumber(q.season_days)} in the season`}
              />
              <Stat label="Freshness, typical" value={q.measures.freshness.median} decimals={1} unit="/ 10" />
              <Stat label="Mood, typical" value={q.measures.mood.median} decimals={1} unit="/ 10" />
              <Stat
                label="Sleep, self-reported"
                value={q.measures.sleep_hours.median}
                decimals={1}
                unit="h"
                hint={q.travel_days ? `${plural(q.travel_days, 'travel day')}, ${formatNumber(q.travel_hours)} h` : undefined}
              />
              <Stat
                label="Coach rating, typical"
                value={q.coach_median}
                decimals={1}
                unit="/ 10"
                hint={q.coach_weeks.length ? `${plural(q.coach_weeks.length, 'week')} rated` : undefined}
              />
            </StatStrip>
            <ScaleKey />
            {/* A day needs about 1.5 px: on a phone the grid scrolls sideways instead of squashing. */}
            <div className={styles.wideChart}>
              <Chart option={option} height={questionnaireHeight(rows)} summary={questionnaireSummary(q)} />
            </div>
          </div>
        )}
      </DataState>
    </Panel>
  )
}
