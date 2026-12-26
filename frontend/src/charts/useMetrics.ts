import { useEffect, useState } from 'react'
import { getMetrics, type MetricInfo } from '../api'
import { load } from '../lib/load'

/** `items` is null while loading, and when `error` says why there are none. */
export type Metrics = { items: MetricInfo[] | null; error: string | null; retry: () => void }

/** Every metric that a graph can show. Asked for once, when `isNeeded` becomes true. */
export function useMetrics(isNeeded: boolean): Metrics {
  const [items, setItems] = useState<MetricInfo[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const mustLoad = isNeeded && items === null

  useEffect(() => {
    if (!mustLoad) return
    const show = (loaded: MetricInfo[]) => {
      setItems(loaded)
      setError(null) // from an earlier attempt
    }
    return load(getMetrics, show, setError)
  }, [mustLoad, attempt])

  function retry() {
    setError(null)
    setAttempt((n) => n + 1)
  }

  return { items, error, retry }
}
