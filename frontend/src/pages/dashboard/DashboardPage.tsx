import { useState } from 'react'
import { useMetrics } from '../../charts/useMetrics'
import { Button } from '../../components/Button'
import { ConfigureIcon } from '../../components/icons'
import { EmptyState, ErrorState, LoadingState } from '../../components/States'
import { useStored } from '../../lib/useStored'
import { useRiders } from '../../riders/riders'
import { useSavedItems } from '../../saved/savedItems'
import { ChartArea } from './ChartArea'
import { chartName, DEFAULT_CHARTS, existing, graphIdOf, graphKey, isChartList, isColumns, toggleChart, type ChartId, type Columns, type ShownId } from './charts'
import { ConfigurationPanel } from './ConfigurationPanel'
import styles from './DashboardPage.module.css'
import { GraphBuilder } from './graphs/GraphBuilder'
import { UserGraph } from './graphs/UserGraph'
import { PowerRadar } from './PowerRadar'
import { RiderPowerRadar } from './RiderPowerRadar'
import { SummaryChart } from './SummaryChart'
import { SUMMARY_CHARTS } from './summaryCharts'
import { ViewTabs } from './ViewTabs'

const DEFAULT_COLUMNS: Columns = 2
const isViewId = (value: unknown): value is number | null => value === null || Number.isInteger(value)

/** Charts for the selected riders, with the configuration panel above them. */
export function DashboardPage() {
  const { selected, riders, error } = useRiders()
  // Without a roster no chart can load. The Cyclists panel shows the error.
  const hasNoRoster = riders === null && error !== null
  const [configuring, setConfiguring] = useState(false)
  const [building, setBuilding] = useState(false)
  const { graphs } = useSavedItems()
  const [chosen, setShown] = useStored<ShownId[]>('velodrome.charts', DEFAULT_CHARTS, isChartList)
  const shown = existing(chosen, graphs.items)
  const metrics = useMetrics(building || shown.some((id) => graphIdOf(id) !== null))
  const [openViewId, setOpenViewId] = useStored<number | null>('velodrome.view', null, isViewId)
  const [columns, setColumns] = useStored('velodrome.columns', DEFAULT_COLUMNS, isColumns)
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

      {/* Stays when closed, so a save that fails meanwhile still shows its error. */}
      <ConfigurationPanel
        isOpen={configuring}
        shown={shown}
        onToggleChart={(id) => setShown(toggleChart(shown, id))}
        onNewGraph={() => setBuilding(true)}
        columns={columns}
        onColumnsChange={setColumns}
        viewTabs={<ViewTabs shown={shown} onShow={setShown} openId={openViewId} onOpenIdChange={setOpenViewId} />}
      />

      {building && (
        <GraphBuilder
          metrics={metrics}
          onSaved={(graph) => setShown(toggleChart(shown, graphKey(graph.graph_id)))}
          onClose={() => setBuilding(false)}
        />
      )}

      <ChartArea riderCount={hasNoRoster ? 0 : selected.length} chartCount={shown.length}>
        <div className={styles.charts} data-columns={columns}>
          {shown.map((shownId) => {
            const graphId = graphIdOf(shownId)
            if (graphId !== null) {
              const graph = graphs.items?.find((g) => g.graph_id === graphId)
              if (graph) return <UserGraph key={shownId} graph={graph} metrics={metrics} />
              return (
                <section key={shownId} className={styles.chart} aria-label="My graph">
                  {graphs.error === null ? (
                    <LoadingState />
                  ) : (
                    <ErrorState onRetry={graphs.retryLoad}>{graphs.error}</ErrorState>
                  )}
                </section>
              )
            }
            const id = shownId as ChartId
            if (id === 'peak-power') return <PowerRadar key={id} title={chartName(id)} />
            if (id === 'peak-power-per-cyclist') return <RiderPowerRadar key={id} title={chartName(id)} />
            const definition = SUMMARY_CHARTS[id]
            if (definition) return <SummaryChart key={id} title={chartName(id)} definition={definition} />
            return (
              <section key={id} className={styles.chart} aria-labelledby={`chart-${id}`}>
                <h2 id={`chart-${id}`} className={styles.chartTitle}>
                  {chartName(id)}
                </h2>
                <EmptyState title="This chart is not ready yet" />
              </section>
            )
          })}
        </div>
      </ChartArea>
    </div>
  )
}
