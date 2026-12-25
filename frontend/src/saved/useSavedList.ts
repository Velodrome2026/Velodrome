import { useEffect, useState } from 'react'
import { load } from '../lib/load'
import type { SavedList } from './savedItems'

/** Loads one list of saved items. `setList` is for changes after that. */
export function useSavedList<T>(request: (signal: AbortSignal) => Promise<T[]>) {
  const [list, setList] = useState<SavedList<T>>({ items: null, error: null })
  const [attempt, setAttempt] = useState(0)

  useEffect(
    () =>
      load(
        request,
        (items) => setList({ items, error: null }),
        (error) => setList({ items: null, error }),
      ),
    [request, attempt],
  )

  function retryLoad() {
    setList({ items: null, error: null })
    setAttempt((n) => n + 1)
  }

  return { list, setList, retryLoad }
}
