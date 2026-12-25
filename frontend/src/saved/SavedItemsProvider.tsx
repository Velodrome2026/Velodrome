import type { ReactNode } from 'react'
import { getGraphs } from '../api'
import { SavedItemsContext } from './savedItems'
import { usePins } from './usePins'
import { useSavedList } from './useSavedList'
import { useViews } from './useViews'

/** Loads the user's pins, views and graphs as soon as they are signed in. One that fails doesn't hide the others. */
export function SavedItemsProvider({ children }: { children: ReactNode }) {
  const pins = usePins()
  const views = useViews()
  const { list: graphs } = useSavedList(getGraphs)
  return <SavedItemsContext value={{ pins, views, graphs }}>{children}</SavedItemsContext>
}
