import { useEffect, useState } from 'react'
import { getBenchmarks, type Benchmark } from '../api'

/** The benchmark levels of every radar duration, in W and W/kg. They don't depend on the riders or the dates. */
export function useBenchmarks() {
  const [benchmarks, setBenchmarks] = useState<Benchmark[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    getBenchmarks(signal).then(
      (rows) => {
        if (!signal.aborted) setBenchmarks(rows)
      },
      (failure: Error) => {
        if (!signal.aborted) setError(failure.message)
      },
    )
    return () => {
      controller.abort()
      setError(null) // it was about this request
    }
  }, [attempt])

  return { benchmarks, error, retry: () => setAttempt((n) => n + 1) }
}
