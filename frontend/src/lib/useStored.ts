import { useState } from 'react'

/** Like useState, but the value survives a reload. A stored value that `isValid` refuses is ignored. */
export function useStored<T>(key: string, initial: T, isValid: (value: unknown) => value is T) {
  const [value, setValue] = useState<T>(() => {
    const stored = read(key)
    return isValid(stored) ? stored : initial
  })

  function store(next: T) {
    setValue(next)
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      // Storage is full or blocked: the choice still holds until the page is closed.
    }
  }

  return [value, store] as const
}

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}
