import type { ReactNode } from 'react'
import { SavedItemsContext } from './savedItems'
import { useGraphs } from './useGraphs'
import { usePins } from './usePins'
import { useViews } from './useViews'

/** Loads the user's pins, views and graphs as soon as they are signed in. One that fails doesn't hide the others. */
export function SavedItemsProvider({ children }: { children: ReactNode }) {
  const pins = usePins()
  const views = useViews()
  const graphs = useGraphs()
  return <SavedItemsContext value={{ pins, views, graphs }}>{children}</SavedItemsContext>
}
