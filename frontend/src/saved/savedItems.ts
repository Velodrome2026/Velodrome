import { createContext, useContext } from 'react'
import type { Graph, View } from '../api'

/** `items` is null while loading, and when `error` says why there are none. */
export type SavedList<T> = { items: T[] | null; error: string | null }

export type SavedItems = {
  /** Rider ids, in the order they were pinned. */
  pins: SavedList<number>
  /** Oldest first. */
  views: SavedList<View>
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
