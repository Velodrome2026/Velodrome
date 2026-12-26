import type { ReactNode } from 'react'
import { ChartIcon, RidersIcon } from '../../components/icons'
import { EmptyState } from '../../components/States'
import styles from './ChartArea.module.css'

type Props = {
  riderCount: number
  chartCount: number
  /** No graph at all is ticked for the menu, so there is none to pick. */
  isMenuEmpty?: boolean
  children?: ReactNode
}

/** The charts, or what the user still has to choose before there are any. Riders come first. */
export function ChartArea({ riderCount, chartCount, isMenuEmpty = false, children }: Props) {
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
          {isMenuEmpty
            ? 'No graphs are ticked. Open Configure and tick some in Manage graphs'
            : 'Open Configure and pick charts from Basic Graphs or My Graphs'}
        </EmptyState>
      </div>
    )
  }
  return children
}
