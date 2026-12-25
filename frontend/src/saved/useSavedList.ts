import { useEffect, useState } from 'react'
import { load } from '../lib/load'
import type { SavedList } from './savedItems'

/** Loads one list of saved items. `setList` is for changes after that. */
export function useSavedList<T>(request: (signal?: AbortSignal) => Promise<T[]>) {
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

  /** Changes the items, once they are loaded. */
  const change = (next: (items: T[]) => T[]) =>
    setList(({ items, error }) => ({ items: items && next(items), error }))

  /** After a failure the list may be out of date: the item was deleted elsewhere, or saved and the answer got lost. */
  async function saving<R>(saved: Promise<R>): Promise<R> {
    try {
      return await saved
    } catch (error) {
      await request().then((items) => setList({ items, error: null })).catch(() => {}) // the first error is shown
      throw error
    }
  }

  return { list, setList, retryLoad, change, saving }
}
