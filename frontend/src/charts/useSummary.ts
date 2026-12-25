import { useEffect, useState } from 'react'
import { getSummary, type DateRange, type Granularity, type SeriesRequest, type SummaryResult } from '../api'

/**
 * The values of one chart, from POST /api/summary. Asks again only for other dates, another granularity or a
 * rider who isn't in the answer yet. While a rider loads the last answer stays, so the chart keeps its zoom.
 * `series` must be the same object on every render.
 */
export function useSummary(granularity: Granularity, series: SeriesRequest[], dates: DateRange, riderIds: number[]) {
  const { summaries, error, retry } = useSummaries(granularity, series, [dates], riderIds)
  return { summary: summaries?.[0] ?? null, error, retry }
}

/** As `useSummary`, for several date ranges at once: a request and an answer for each, in the same order. */
export function useSummaries(granularity: Granularity, series: SeriesRequest[], ranges: DateRange[], riderIds: number[]) {
  // As text, so that the same days in a new object are not other dates.
  const days = JSON.stringify(ranges.map(({ start, end }) => [start, end]))
  const [answer, setAnswer] = useState<{ days: string; granularity: Granularity; summaries: SummaryResult[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  // Values of other dates or periods are never shown, also not while the new ones load.
  const isCurrent = answer?.days === days && answer.granularity === granularity
  const summaries = isCurrent ? answer.summaries : null
  const isMissingRider = riderIds.some((id) => !summaries?.every((s) => s.results.some((r) => r.rider_id === id)))
  const riders = riderIds.join(',')

  useEffect(() => {
    if (!isMissingRider) return
    const controller = new AbortController()
    const { signal } = controller
    const rider_ids = riders.split(',').map(Number)
    Promise.all(
      (JSON.parse(days) as [string, string][]).map(([start_date, end_date]) =>
        getSummary({ start_date, end_date, rider_ids, granularity, series }, signal),
      ),
    ).then(
      (results) => {
        if (!signal.aborted) setAnswer({ days, granularity, summaries: results })
      },
      (failure: Error) => {
        if (!signal.aborted) setError(failure.message)
      },
    )
    return () => {
      controller.abort()
      setError(null) // it was about this request
    }
  }, [isMissingRider, riders, days, granularity, series, attempt])

  return { summaries, error, retry: () => setAttempt((n) => n + 1) }
}
