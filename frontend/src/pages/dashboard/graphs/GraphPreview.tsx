import { useMemo } from 'react'
import type { MetricInfo } from '../../../api'
import type { GraphDefinition } from './definition'
import { GraphCard } from './GraphCard'
import { graphRanges, graphRequest } from './graphData'
import { SAMPLE_DATES, SAMPLE_RIDERS, sampleSummary } from './sampleData'
import { useGraphChoices } from './useGraphChoices'

type Props = { name: string; definition: GraphDefinition; metrics: MetricInfo[] }

/** A graph that isn't saved yet, with made-up values. It asks the server for nothing. */
export function GraphPreview({ name, definition, metrics }: Props) {
  const choices = useGraphChoices(definition, SAMPLE_RIDERS)
  const { view, riders } = choices
  const { ranges, summaries } = useMemo(() => {
    const request = graphRequest(definition, view.granularity, metrics)
    const ranges = graphRanges(definition, SAMPLE_DATES[request.granularity])
    const rider_ids = riders.map((r) => r.riderId)
    return {
      ranges,
      summaries: ranges.map(({ start, end }) => sampleSummary({ start_date: start, end_date: end, rider_ids, ...request })),
    }
  }, [definition, view.granularity, metrics, riders])
  return (
    <GraphCard
      name={name}
      definition={definition}
      metrics={metrics}
      choices={choices}
      ranges={ranges}
      summaries={summaries}
      isSample
    />
  )
}
