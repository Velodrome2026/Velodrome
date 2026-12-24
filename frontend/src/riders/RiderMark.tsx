import type { SelectedRider } from './state'
import { riderColor, SHAPE_PATHS } from './shapes'
import styles from './RiderMark.module.css'

/** The rider's colour and shape in the charts. Decorative: always next to the rider's name. */
export function RiderMark({ color, shape }: Pick<SelectedRider, 'color' | 'shape'>) {
  return (
    <svg className={styles.mark} viewBox="0 0 12 12" aria-hidden="true">
      <path d={SHAPE_PATHS[shape]} fill={riderColor(color)} />
    </svg>
  )
}
