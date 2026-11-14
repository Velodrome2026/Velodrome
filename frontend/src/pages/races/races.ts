import type { Expectations } from '../../api'

/** Share of DS verdicts that were "met" or "above", e.g. "78%". */
export function metShare(e: Expectations): number | null {
  const all = e.Below + e.Met + e.Above
  return all ? (e.Met + e.Above) / all : null
}
