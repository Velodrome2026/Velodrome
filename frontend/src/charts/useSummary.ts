import { useEffect, useState } from 'react'
import { getSummary, type DateRange, type Granularity, type SeriesRequest, type SummaryResult } from '../api'

/**
 * The values of one chart, from POST /api/summary. Asks again only for other dates or a rider who isn't in the
 * answer yet. Until then the last answer stays, so the chart keeps its zoom.
 * `series` must be the same object on every render.
 */
export function useSummary(granularity: Granularity, series: SeriesRequest[], dates: DateRange, riderIds: number[]) {
  const { start, end } = dates
  const [answer, setAnswer] = useState<{ dates: DateRange; summary: SummaryResult } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  // Values of other dates are never shown, also not while the new ones load.
  const summary = answer?.dates.start === start && answer.dates.end === end ? answer.summary : null
  const isMissingRider = riderIds.some((id) => !summary?.results.some((r) => r.rider_id === id))
  const riders = riderIds.join(',')

  useEffect(() => {
    if (!isMissingRider) return
    const controller = new AbortController()
    const { signal } = controller
    getSummary(
      { start_date: start, end_date: end, rider_ids: riders.split(',').map(Number), granularity, series },
      signal,
    ).then(
      (result) => {
        if (!signal.aborted) setAnswer({ dates: { start, end }, summary: result })
      },
      (failure: Error) => {
        if (!signal.aborted) setError(failure.message)
      },
    )
    return () => {
      controller.abort()
      setError(null) // it was about this request
    }
  }, [isMissingRider, riders, start, end, granularity, series, attempt])

  return { summary, error, retry: () => setAttempt((n) => n + 1) }
}
