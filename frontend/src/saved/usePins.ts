import { useRef, useState } from 'react'
import { getPins, savePin } from '../api'
import type { SavedList } from './savedItems'
import { useSavedList } from './useSavedList'

type SaveError = { riderId: number; wasPinned: boolean; message: string }

/** Rider ids, on any roster. */
export type Pins = SavedList<number> & {
  /** Changes that weren't saved, and so were undone. The next change to the same rider removes its error. */
  saveErrors: readonly SaveError[]
  togglePin: (riderId: number) => void
  retryLoad: () => void
}

/** The signed-in user's pins. A change shows at once, and is undone when the server doesn't save it. */
export function usePins(): Pins {
  const { list, setList, retryLoad } = useSavedList(getPins)
  const [saveErrors, setSaveErrors] = useState<readonly SaveError[]>([])
  const saving = useRef(new Set<number>())

  function setPin(riderId: number, isPinned: boolean) {
    // From the current list, so that undoing one change keeps the others.
    setList(({ items, error }) => {
      const others = (items ?? []).filter((id) => id !== riderId)
      return { items: isPinned ? [...others, riderId] : others, error }
    })
  }

  function togglePin(riderId: number) {
    // One change per rider at a time: two requests could reach the server in the wrong order.
    if (!list.items || saving.current.has(riderId)) return
    const wasPinned = list.items.includes(riderId)
    saving.current.add(riderId)
    setSaveErrors((errors) => errors.filter((e) => e.riderId !== riderId))
    setPin(riderId, !wasPinned)
    savePin(riderId, !wasPinned)
      .catch((error: Error) => {
        setPin(riderId, wasPinned)
        setSaveErrors((errors) => [...errors, { riderId, wasPinned, message: error.message }])
      })
      .finally(() => saving.current.delete(riderId))
  }

  return { ...list, saveErrors, togglePin, retryLoad }
}
