import { useState } from 'react'
import type { Graph } from '../../api'
import { useMetrics } from '../../charts/useMetrics'
import { Button } from '../../components/Button'
import { ConfigureIcon } from '../../components/icons'
import { EmptyState, ErrorState, LoadingState } from '../../components/States'
import { useStored } from '../../lib/useStored'
import { useRiders } from '../../riders/riders'
import { useSavedItems } from '../../saved/savedItems'
import { ChartArea } from './ChartArea'
import { chartName, CHARTS, DEFAULT_CHARTS, existing, graphIdOf, graphKey, isChartList, isColumns, toggleChart, type ChartId, type Columns, type ShownId } from './charts'
import { ConfigurationPanel } from './ConfigurationPanel'
import styles from './DashboardPage.module.css'
import { GraphBuilder } from './graphs/GraphBuilder'
import { ManageGraphs } from './graphs/ManageGraphs'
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
  const [managing, setManaging] = useState(false)
  /** The graph in the builder. It is a copy: the list can lose the graph while the window is open. */
  const [building, setBuilding] = useState<'new' | Graph | null>(null)
  const { graphs } = useSavedItems()
  const [chosen, setChosen] = useStored<ShownId[]>('velodrome.charts', DEFAULT_CHARTS, isChartList)
  /** Left out of the menu in the panel. Kept instead of the ticked ones, so a graph made elsewhere starts ticked. */
  const [leftOut, setLeftOut] = useStored<ShownId[]>('velodrome.unticked', [], isChartList)
  const shown = existing(chosen, graphs.items)
  const unticked = existing(leftOut, graphs.items).filter((id) => !shown.includes(id))
  const metrics = useMetrics(building !== null || managing || shown.some((id) => graphIdOf(id) !== null))
  const [openViewId, setOpenViewId] = useStored<number | null>('velodrome.view', null, isViewId)
  const [columns, setColumns] = useStored('velodrome.columns', DEFAULT_COLUMNS, isColumns)
  const isMenuEmpty = graphs.items !== null && unticked.length === CHARTS.length + graphs.items.length

  /** Both are kept together, so that what is on the page is never left out of the menu. */
  function show(charts: ShownId[], notInMenu = unticked) {
    setChosen(charts)
    setLeftOut(notInMenu)
  }

  /** Without its chip a graph couldn't be taken off the page, so it goes with it. */
  function toggleTick(id: ShownId) {
    if (unticked.includes(id)) show(shown, unticked.filter((other) => other !== id))
    else show(shown.filter((other) => other !== id), [...unticked, id])
  }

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
        unticked={unticked}
        onToggleChart={(id) => show(toggleChart(shown, id))}
        onNewGraph={() => setBuilding('new')}
        onManageGraphs={() => setManaging(true)}
        columns={columns}
        onColumnsChange={setColumns}
        viewTabs={
          <ViewTabs
            shown={shown}
            unticked={unticked}
            onShow={show}
            openId={openViewId}
            onOpenIdChange={setOpenViewId}
          />
        }
      />

      {managing && (
        <ManageGraphs
          unticked={unticked}
          metrics={metrics}
          isCovered={building !== null}
          onToggleTick={toggleTick}
          onNewGraph={() => setBuilding('new')}
          onEditGraph={setBuilding}
          onClose={() => setManaging(false)}
        />
      )}
      {building && (
        <GraphBuilder
          graph={building === 'new' ? undefined : building}
          metrics={metrics}
          // An edited graph stays where it is, on the page or not.
          onSaved={(graph) => building === 'new' && show(toggleChart(shown, graphKey(graph.graph_id)))}
          onClose={() => setBuilding(null)}
        />
      )}

      <ChartArea riderCount={hasNoRoster ? 0 : selected.length} chartCount={shown.length} isMenuEmpty={isMenuEmpty}>
        <div className={styles.charts} data-columns={columns}>
          {shown.map((shownId) => {
            const graphId = graphIdOf(shownId)
            if (graphId !== null) {
              const graph = graphs.items?.find((g) => g.graph_id === graphId)
              if (graph) {
                // An edited graph starts again: its old answers and choices are about the old definition.
                const key = `${shownId} ${JSON.stringify(graph.definition)}`
                return <UserGraph key={key} graph={graph} metrics={metrics} />
              }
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
