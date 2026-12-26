import { useMemo } from 'react'
import type { DateRange, MetricInfo, SummaryResult } from '../../../api'
import { ChartCard } from '../../../charts/ChartCard'
import type { GraphDefinition } from './definition'
import { buildGraph, graphLines, graphNotes, graphSubtitle, isAboutOneRider, KINDS, linesAre } from './graphData'
import type { useGraphChoices } from './useGraphChoices'

type Props = {
  name: string
  definition: GraphDefinition
  /** null: still loading. */
  metrics: MetricInfo[] | null
  choices: ReturnType<typeof useGraphChoices>
  /** The chosen dates, then the ones to compare with (`graphRanges`). */
  ranges: DateRange[]
  /** An answer for each of the ranges. null: still loading. */
  summaries: SummaryResult[] | null
  error?: string | null
  onRetry?: () => void
  /** The answers are made up. */
  isSample?: boolean
}

/** A user's own graph, from its definition and the answers. Its preview is the same card, with made-up answers. */
export function GraphCard({ name, definition, metrics, choices, ranges, summaries, error, onRetry, isSample }: Props) {
  const { view, riders, settings } = choices
  const rider = isAboutOneRider(definition) ? riders[0] : undefined
  const data = useMemo(() => {
    if (!metrics || !summaries || riders.length === 0) return null
    // While another rider loads, the last answers are still about the one before.
    if (rider && !summaries.every((s) => s.results.some((r) => r.rider_id === rider.riderId))) return null
    return buildGraph(definition, view, metrics, summaries, riders, ranges)
  }, [definition, view, metrics, summaries, riders, rider, ranges])
  const subtitle = metrics ? graphSubtitle(definition, view.granularity, metrics) : ''
  const lines = useMemo(
    () => graphLines(definition, view.granularity, metrics ?? [], riders),
    [definition, view.granularity, metrics, riders],
  )
  const legendLabel = linesAre(definition)
  return (
    <ChartCard
      key={legendLabel} // a line's number can be a rider's id, so what is off can't be kept from one to the other
      title={name}
      subtitle={rider ? `${rider.name} · ${subtitle}` : subtitle}
      dates={ranges[0]}
      kind={KINDS[definition.type]}
      riders={lines}
      data={data}
      error={error}
      onRetry={onRetry}
      settings={settings}
      legendLabel={legendLabel}
      drawingOf={rider && legendLabel !== 'Riders' ? `${rider.name}: ${lines.map((l) => l.name).join(', ')}` : undefined}
      emptyText={rider && `${rider.name} has no values for these dates`}
      notes={metrics ? graphNotes(definition, view, ranges, metrics) : []}
      fileTitle={rider && `${name} - ${rider.name}`}
      isSample={isSample}
    />
  )
}
