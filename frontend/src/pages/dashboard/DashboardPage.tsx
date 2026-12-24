import { useState } from 'react'
import { Button } from '../../components/Button'
import { ConfigureIcon } from '../../components/icons'
import { useRiders } from '../../riders/riders'
import { ChartArea } from './ChartArea'
import styles from './DashboardPage.module.css'

/** Charts for the selected riders, with the configuration panel above them. */
export function DashboardPage() {
  const { selected } = useRiders()
  const [configuring, setConfiguring] = useState(false)
  return (
    <div className={styles.page}>
      <title>Dashboard - Velodrome</title>
      <h1 className="visually-hidden">Dashboard</h1>

      <div className={styles.bar}>
        <Button
          variant="primary"
          icon={<ConfigureIcon />}
          aria-expanded={configuring}
          onClick={() => setConfiguring((open) => !open)}
        >
          Configure
        </Button>
      </div>

      {/* The panel's content is #34. */}
      {configuring && (
        <section className={styles.configuration} aria-label="Configuration">
          <p>Dates, charts and layout are not ready yet.</p>
        </section>
      )}

      {/* No charts yet: they come with #34. */}
      <ChartArea riderCount={selected.length} chartCount={0} />
    </div>
  )
}
