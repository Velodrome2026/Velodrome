import { useCallback, useEffect, useRef, useState } from 'react'
import type { LoadStatus } from '../components'

export type ApiState<T> = {
  status: LoadStatus
  data: T | undefined
  error: string | undefined
  retry: () => void
}

/**
 * Load data for a component. `key` names what is loaded (e.g. "riders:2024"): a new key loads
 * again and cancels the previous request. `isEmpty` decides when loaded data counts as empty.
 * Pass `key = null` to wait (e.g. until a season is known).
 */
export function useApi<T>(
  key: string | null,
  load: (signal: AbortSignal) => Promise<T>,
  isEmpty: (data: T) => boolean = () => false,
): ApiState<T> {
  // The latest loader, without restarting the request when the function identity changes.
  const loadRef = useRef(load)
  useEffect(() => {
    loadRef.current = load
  })

  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<{ key: string | null; attempt: number; data?: T; error?: string; done: boolean }>({
    key: null,
    attempt: 0,
    done: false,
  })

  useEffect(() => {
    if (key === null) return
    const controller = new AbortController()
    loadRef
      .current(controller.signal)
      .then((data) => setState({ key, attempt, data, done: true }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setState({ key, attempt, error: error instanceof Error ? error.message : String(error), done: true })
      })
    return () => controller.abort()
  }, [key, attempt])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])

  // Anything not yet loaded for the current key and attempt counts as loading.
  const current = state.done && state.key === key && state.attempt === attempt
  if (!current) return { status: 'loading', data: undefined, error: undefined, retry }
  if (state.error !== undefined) return { status: 'error', data: undefined, error: state.error, retry }
  const data = state.data as T
  return { status: isEmpty(data) ? 'empty' : 'ready', data, error: undefined, retry }
}
