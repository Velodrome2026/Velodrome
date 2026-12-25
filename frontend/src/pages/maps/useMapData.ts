import { useEffect, useState } from 'react'
import { load } from '../../lib/load'

type Answer<T> = { key: string; scope: string; data: T | null; error: string | null }

/**
 * Loads data for the selected riders. `scope` is what else the data depends on, such as the day.
 *
 * While other riders load, `data` stays the last answer of the same scope, so the map doesn't go blank.
 */
export function useMapData<T>(
  riderIds: number[],
  scope: string,
  request: (riderIds: number[], scope: string, signal: AbortSignal) => Promise<T>,
) {
  const [answer, setAnswer] = useState<Answer<T> | null>(null)
  const [attempt, setAttempt] = useState(0)
  const ids = riderIds.join()
  const key = `${ids} ${scope} ${attempt}`

  useEffect(() => {
    if (!ids) return
    return load(
      (signal) => request(ids.split(',').map(Number), scope, signal),
      (data) => setAnswer({ key, scope, data, error: null }),
      (error) => setAnswer({ key, scope, data: null, error }),
    )
  }, [ids, scope, key, request])

  return {
    data: answer?.scope === scope ? answer.data : null,
    error: answer?.key === key ? answer.error : null,
    isLoading: answer?.key !== key,
    retry: () => setAttempt((n) => n + 1),
  }
}
