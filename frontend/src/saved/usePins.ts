import { useEffect, useRef, useState } from 'react'
import { getPins, savePin } from '../api'
import { load } from '../lib/load'
import type { SavedList } from './savedItems'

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
  const [list, setList] = useState<SavedList<number>>({ items: null, error: null })
  const [saveErrors, setSaveErrors] = useState<readonly SaveError[]>([])
  const [attempt, setAttempt] = useState(0)
  const saving = useRef(new Set<number>())

  useEffect(
    () =>
      load(
        getPins,
        (items) => setList({ items, error: null }),
        (error) => setList({ items: null, error }),
      ),
    [attempt],
  )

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

  function retryLoad() {
    setList({ items: null, error: null })
    setAttempt((n) => n + 1)
  }

  return { ...list, saveErrors, togglePin, retryLoad }
}
