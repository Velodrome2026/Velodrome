import { useSearchParams } from 'react-router'

/**
 * A page's filters in the address. `update` changes some of them and keeps the rest: pass null to
 * remove one (a filter at its default stays out of the address). It replaces the history entry,
 * so Back leaves the page instead of stepping through every filter change.
 */
export function useUrlFilters(): [URLSearchParams, (changes: Record<string, string | null>) => void] {
  const [params, setParams] = useSearchParams()
  function update(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) next.delete(key)
      else next.set(key, value)
    }
    setParams(next, { replace: true })
  }
  return [params, update]
}
