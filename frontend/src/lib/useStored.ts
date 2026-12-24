import { useState } from 'react'
import { useSession } from '../session/session'
import { readStored, store } from './storage'

/** Like useState, but the user finds the value again later. A stored value that `isValid` refuses is ignored. */
export function useStored<T>(key: string, initial: T, isValid: (value: unknown) => value is T) {
  const userKey = `${key}.${useSession().user.user_id}`
  const [value, setValue] = useState<T>(() => {
    const stored = readStored(userKey)
    return isValid(stored) ? stored : initial
  })

  function change(next: T) {
    setValue(next)
    store(userKey, next)
  }

  return [value, change] as const
}
