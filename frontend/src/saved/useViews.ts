import { createView, deleteView, getViews, updateView, type View, type ViewInput } from '../api'
import type { SavedList } from './savedItems'
import { useSavedList } from './useSavedList'

/** Oldest first. */
export type Views = SavedList<View> & {
  /** These three change the list once the server has saved. When it doesn't, they throw an error that can be shown. */
  create: (view: ViewInput) => Promise<View>
  update: (viewId: number, view: ViewInput) => Promise<void>
  remove: (viewId: number) => Promise<void>
  retryLoad: () => void
}

/** The signed-in user's saved views. */
export function useViews(): Views {
  const { list, retryLoad, change, saving } = useSavedList(getViews)

  async function create(view: ViewInput) {
    const created = await saving(createView(view))
    change((views) => [...views, created])
    return created
  }

  async function update(viewId: number, view: ViewInput) {
    const updated = await saving(updateView(viewId, view))
    change((views) => views.map((other) => (other.view_id === viewId ? updated : other)))
  }

  async function remove(viewId: number) {
    await saving(deleteView(viewId))
    change((views) => views.filter((view) => view.view_id !== viewId))
  }

  return { ...list, create, update, remove, retryLoad }
}
