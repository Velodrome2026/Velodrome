import { useMemo } from 'react'
import type { Graph } from '../../../api'
import type { Metrics } from '../../../charts/useMetrics'
import { useSummaries } from '../../../charts/useSummary'
import { useChartRiders, useRiders } from '../../../riders/riders'
import { GraphCard } from './GraphCard'
import { graphRanges, graphRequest } from './graphData'
import { useGraphChoices } from './useGraphChoices'

/** A saved graph with the values of the chosen riders and dates. */
export function UserGraph({ graph, metrics }: { graph: Graph; metrics: Metrics }) {
  const { name, definition } = graph
  const { dates } = useRiders()
  const choices = useGraphChoices(definition, useChartRiders())
  const { granularity } = choices.view
  const request = useMemo(
    () => metrics.items && graphRequest(definition, granularity, metrics.items),
    [definition, granularity, metrics.items],
  )
  const ranges = useMemo(() => graphRanges(definition, dates), [definition, dates])
  const answers = useSummaries(
    request?.granularity ?? 'range',
    request?.series ?? NOTHING,
    ranges,
    // Without the metrics it isn't known what to ask for.
    request ? choices.riders.map((r) => r.riderId) : [],
  )

  function retry() {
    if (metrics.error) metrics.retry()
    if (answers.error) answers.retry()
  }

  return (
    <GraphCard
      name={name}
      definition={definition}
      metrics={metrics.items}
      choices={choices}
      ranges={ranges}
      summaries={answers.summaries}
      error={metrics.error ?? answers.error}
      onRetry={retry}
    />
  )
}

const NOTHING: [] = []
