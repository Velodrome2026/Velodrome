import { useMemo, useState } from 'react'
import { ChartCard } from '../../charts/ChartCard'
import { useBenchmarks } from '../../charts/useBenchmarks'
import { useSummary } from '../../charts/useSummary'
import { useChartRiders, useRiders } from '../../riders/riders'
import { PowerTable } from './PowerTable'
import { POWER_UNITS, POWER_RADAR, toChartData, toLevels, type PowerUnit } from './summaryCharts'

const SERIES = POWER_RADAR.series.map((s) => s.request)

/** The team's best powers at 10 durations: a radar over the benchmark levels, and the same values in a table. */
export function PowerRadar({ title }: { title: string }) {
  const { dates } = useRiders()
  const riders = useChartRiders()
  const [unit, setUnit] = useState<PowerUnit>('W/kg')
  const powers = useSummary(POWER_RADAR.granularity, SERIES, dates, riders.map((r) => r.riderId))
  const levels = useBenchmarks()
  const data = useMemo(() => {
    if (!powers.summary || !levels.benchmarks) return null
    return { ...toChartData(POWER_RADAR, powers.summary, unit), levels: toLevels(levels.benchmarks, unit) }
  }, [powers.summary, levels.benchmarks, unit])

  function retry() {
    if (powers.error) powers.retry()
    if (levels.error) levels.retry()
  }

  return (
    <ChartCard
      title={title}
      subtitle={`${POWER_RADAR.subtitle} · ${unit}`}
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
