import { useState } from 'react'

/** `column` is a position in the metrics, or the names of the riders or periods. */
export type Sort = { column: number | 'name'; isDescending: boolean }

/** What the user chose in a PowerTable. */
export function useTableChoices() {
  const [levelName, setLevelName] = useState('75th') // the level that the rider classes use
  const [sort, setSort] = useState<Sort | null>(null) // null: the order of `riders`
  return { levelName, setLevelName, sort, setSort }
}
