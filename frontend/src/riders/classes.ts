import type { RiderClass, RiderClassKey } from '../api'

/** In the order of the menu. The rules are the server's (src/velodrome/data/rider_class.py). */
export const CLASSES: Record<RiderClassKey, { label: string; letter: string }> = {
  sprinter: { label: 'Sprinter', letter: 'S' },
  puncher: { label: 'Puncher', letter: 'P' },
  climber: { label: 'Climber', letter: 'C' },
  time_trialist: { label: 'Time trialist', letter: 'TT' },
  all_rounder: { label: 'All-rounder', letter: 'A' },
  domestique: { label: 'Domestique', letter: 'D' },
}

/** "Sprinter", or for an all-rounder also why: "All-rounder: sprinter, climber". */
export function classText(key: RiderClassKey, strengths: RiderClass['strengths']): string {
  const { label } = CLASSES[key]
  if (key !== 'all_rounder') return label
  return `${label}: ${strengths.map((s) => CLASSES[s].label.toLowerCase()).join(', ')}`
}
