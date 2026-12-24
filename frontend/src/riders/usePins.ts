import { useEffect, useRef, useState } from 'react'
import { getPins, savePin } from '../api'

type SaveError = { riderId: number; wasPinned: boolean; message: string }

export type Pins = {
  /** Ids of the pinned riders, on any roster. null: not loaded. */
  pinned: readonly number[] | null
  loadError: string | null
  /** Changes that weren't saved, and so were undone. The next change to the same rider removes its error. */
  saveErrors: readonly SaveError[]
  togglePin: (riderId: number) => void
  retryLoad: () => void
}

/** The signed-in user's pins. A change shows at once, and is undone when the server doesn't save it. */
export function usePins(): Pins {
  const [pinned, setPinned] = useState<readonly number[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saveErrors, setSaveErrors] = useState<readonly SaveError[]>([])
  const [attempt, setAttempt] = useState(0)
  const saving = useRef(new Set<number>())

  useEffect(() => {
    const controller = new AbortController()
    getPins(controller.signal).then(
      (pins) => {
        if (!controller.signal.aborted) setPinned(pins)
      },
      (error: Error) => {
        if (!controller.signal.aborted) setLoadError(error.message)
      },
    )
    return () => controller.abort()
  }, [attempt])

  function setPin(riderId: number, isPinned: boolean) {
    // From the current list, so that undoing one change keeps the others.
    setPinned((current) => {
      const others = (current ?? []).filter((id) => id !== riderId)
      return isPinned ? [...others, riderId] : others
    })
  }

  function togglePin(riderId: number) {
    // One change per rider at a time: two requests could reach the server in the wrong order.
    if (!pinned || saving.current.has(riderId)) return
    const wasPinned = pinned.includes(riderId)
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
    setLoadError(null)
    setAttempt((n) => n + 1)
  }

  return { pinned, loadError, saveErrors, togglePin, retryLoad }
}
