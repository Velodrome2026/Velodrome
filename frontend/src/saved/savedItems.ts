import { createContext, useContext } from 'react'
import type { Graph } from '../api'
import type { Pins } from './usePins'
import type { Views } from './useViews'

/** `items` is null while loading, and when `error` says why there are none. */
export type SavedList<T> = { items: T[] | null; error: string | null }

export type SavedItems = {
  pins: Pins
  views: Views
  /** Oldest first. */
  graphs: SavedList<Graph>
}

export const SavedItemsContext = createContext<SavedItems | null>(null)

/** What the signed-in user saved. Guests have none: use it only on pages for admins and coaches. */
export function useSavedItems(): SavedItems {
  const items = useContext(SavedItemsContext)
  if (!items) throw new Error('useSavedItems needs a SavedItemsProvider above it')
  return items
}
