import { useEffect, useState, type ReactNode } from 'react'
import { getGraphs, getPins, getViews } from '../api'
import { load } from '../lib/load'
import { SavedItemsContext, type SavedList } from './savedItems'

/** Loads the user's pins, views and graphs as soon as they are signed in. One that fails doesn't hide the others. */
export function SavedItemsProvider({ children }: { children: ReactNode }) {
  const pins = useSavedList(getPins)
  const views = useSavedList(getViews)
  const graphs = useSavedList(getGraphs)
  return <SavedItemsContext value={{ pins, views, graphs }}>{children}</SavedItemsContext>
}

function useSavedList<T>(request: (signal: AbortSignal) => Promise<T[]>): SavedList<T> {
  const [list, setList] = useState<SavedList<T>>({ items: null, error: null })
  useEffect(
    () =>
      load(
        request,
        (items) => setList({ items, error: null }),
        (error) => setList({ items: null, error }),
      ),
    [request],
  )
  return list
}
