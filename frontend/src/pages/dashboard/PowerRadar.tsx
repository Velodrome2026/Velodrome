import { useMemo, useState } from 'react'
import type { Benchmark } from '../../api'
import { ChartCard } from '../../charts/ChartCard'
import type { Level } from '../../charts/chartData'
import { useBenchmarks } from '../../charts/useBenchmarks'
import { useSummary } from '../../charts/useSummary'
import { useChartRiders, useRiders } from '../../riders/riders'
import { PowerTable } from './PowerTable'
import { bestPower, POWER_UNITS, toChartData, type PowerUnit, type SummaryChartDefinition } from './summaryCharts'

const DURATIONS = [
  ['5s', '5 s'],
  ['10s', '10 s'],
  ['30s', '30 s'],
  ['1min', '1 min'],
  ['5min', '5 min'],
  ['10min', '10 min'],
  ['20min', '20 min'],
  ['30min', '30 min'],
  ['60min', '1 h'],
  ['180min', '3 h'],
] as const

/** Both units are loaded, so switching asks for nothing. */
const DEFINITION: SummaryChartDefinition = {
  subtitle: 'Best of the whole range, against the benchmark levels',
  kind: 'radar',
  granularity: 'range',
  series: DURATIONS.flatMap(([duration, name]) => bestPower(duration, name)),
}
const SERIES = DEFINITION.series.map((s) => s.request)

const PERCENTILES = ['10', '25', '50', '75', '90'] as const

function toLevels(benchmarks: Benchmark[], unit: PowerUnit): Level[] {
  const rows = DURATIONS.map(([duration]) => benchmarks.find((b) => b.duration === duration && b.unit === unit)!)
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
