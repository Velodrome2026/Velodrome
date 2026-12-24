import { Outlet } from 'react-router'
import styles from './RidersLayout.module.css'

/**
 * The riders panel with a page beside it. Dashboard and Maps share one instance, so the panel
 * keeps its state when moving between them. The panel's content is #31.
 */
export function RidersLayout() {
  return (
    <div className={styles.layout}>
      <aside className={styles.panel} aria-labelledby="riders-panel-title">
        <h2 id="riders-panel-title" className={styles.title}>
          Cyclists
        </h2>
        <p className={styles.note}>The rider list is not ready yet.</p>
      </aside>
      <div className={styles.page}>
        <Outlet />
      </div>
    </div>
  )
}
