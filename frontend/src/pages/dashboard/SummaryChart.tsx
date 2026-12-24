import { useMemo, useState } from 'react'
import { ChartCard } from '../../charts/ChartCard'
import { useSummary } from '../../charts/useSummary'
import { useChartRiders, useRiders } from '../../riders/riders'
import { hasPowerUnit, toChartData, type PowerUnit, type SummaryChartDefinition } from './summaryCharts'

const POWER_UNITS: { value: PowerUnit; label: string }[] = [
  { value: 'W/kg', label: 'Relative (W/kg)' },
  { value: 'W', label: 'Absolute (W)' },
]

type Props = { title: string; definition: SummaryChartDefinition }

/** A ready-made chart with the values of the chosen riders and dates. */
export function SummaryChart({ title, definition }: Props) {
  const { dates } = useRiders()
  const riders = useChartRiders()
  const [unit, setUnit] = useState<PowerUnit>('W/kg')
  const isPower = hasPowerUnit(definition)
  const series = useMemo(() => definition.series.map((s) => s.request), [definition])
  const { summary, error, retry } = useSummary(definition.granularity, series, dates, riders.map((r) => r.riderId))
  const data = useMemo(() => summary && toChartData(definition, summary, unit), [definition, summary, unit])
  return (
    <ChartCard
      title={title}
      subtitle={isPower ? `${definition.subtitle} · ${unit}` : definition.subtitle}
      dates={dates}
      kind={definition.kind}
      riders={riders}
      data={data}
      error={error}
      onRetry={retry}
      settings={
        isPower
          ? [{ label: 'Power', value: unit, choices: POWER_UNITS, onChange: (value) => setUnit(value as PowerUnit) }]
          : undefined
      }
    />
  )
}
