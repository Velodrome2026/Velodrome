import { useMemo, useState } from 'react'
import type { Benchmark } from '../../api'
import { ChartCard } from '../../charts/ChartCard'
import type { Level } from '../../charts/chartData'
import { useBenchmarks } from '../../charts/useBenchmarks'
import { useSummary } from '../../charts/useSummary'
import { PERCENTILES, POWER_DURATIONS } from '../../lib/power'
import { useChartRiders, useRiders } from '../../riders/riders'
import { PowerTable } from './PowerTable'
import { bestPower, POWER_UNITS, toChartData, type PowerUnit, type SummaryChartDefinition } from './summaryCharts'

/** Both units are loaded, so switching asks for nothing. */
const DEFINITION: SummaryChartDefinition = {
  subtitle: 'Best of the whole range, against the benchmark levels',
  kind: 'radar',
  granularity: 'range',
  series: POWER_DURATIONS.flatMap(([duration, name]) => bestPower(duration, name)),
}
const SERIES = DEFINITION.series.map((s) => s.request)

function toLevels(benchmarks: Benchmark[], unit: PowerUnit): Level[] {
  const rows = POWER_DURATIONS.map(([duration]) => benchmarks.find((b) => b.duration === duration && b.unit === unit)!)
  return PERCENTILES.map((p) => ({ name: `${p}th`, values: rows.map((row) => row[`p${p}`]) }))
}

/** The team's best powers at 10 durations: a radar over the benchmark levels, and the same values in a table. */
export function PowerRadar({ title }: { title: string }) {
  const { dates } = useRiders()
  const riders = useChartRiders()
  const [unit, setUnit] = useState<PowerUnit>('W/kg')
  const powers = useSummary(DEFINITION.granularity, SERIES, dates, riders.map((r) => r.riderId))
  const levels = useBenchmarks()
  const data = useMemo(() => {
    if (!powers.summary || !levels.benchmarks) return null
    return { ...toChartData(DEFINITION, powers.summary, unit), levels: toLevels(levels.benchmarks, unit) }
  }, [powers.summary, levels.benchmarks, unit])

  function retry() {
    if (powers.error) powers.retry()
    if (levels.error) levels.retry()
  }

  return (
    <ChartCard
      title={title}
      subtitle={`${DEFINITION.subtitle} · ${unit}`}
      dates={dates}
      kind="radar"
      riders={riders}
      data={data}
      error={powers.error ?? levels.error}
      onRetry={retry}
      settings={[
        { label: 'Power', value: unit, choices: POWER_UNITS, onChange: (value) => setUnit(value as PowerUnit) },
      ]}
    >
      {data?.kind === 'radar' && <PowerTable data={data} levels={data.levels} riders={riders} />}
    </ChartCard>
  )
}
