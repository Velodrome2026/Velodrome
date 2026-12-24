import type { ReactNode } from 'react'
import { ChartIcon, RidersIcon } from '../../components/icons'
import { EmptyState } from '../../components/States'
import styles from './ChartArea.module.css'

type Props = { riderCount: number; chartCount: number; children?: ReactNode }

/** The charts, or what the user still has to choose before there are any. Riders come first. */
export function ChartArea({ riderCount, chartCount, children }: Props) {
  if (riderCount === 0) {
    return (
      <div className={styles.empty}>
        <EmptyState title="Select a cyclist" icon={<RidersIcon />}>
          Choose riders in the Cyclists panel to see charts
        </EmptyState>
      </div>
    )
  }
  if (chartCount === 0) {
    return (
      <div className={styles.empty}>
        <EmptyState title="Select a graph" icon={<ChartIcon />}>
          Open Configure and pick charts from Basic Graphs or My Graphs
        </EmptyState>
      </div>
    )
  }
  return children
}
