import { useMemo, useState } from 'react'
import type { Granularity } from '../../api'
import { ChartCard } from '../../charts/ChartCard'
import { hasData } from '../../charts/chartData'
import { useBenchmarks } from '../../charts/useBenchmarks'
import { useSummary } from '../../charts/useSummary'
import { useChartRiders, useRiders } from '../../riders/riders'
import { firstHidden, missingText, shownText, toggleLine, toPeriodLines, withLooks, type LegendChoice } from './periodLines'
import { PowerTable } from './PowerTable'
import { POWER_RADAR, POWER_UNITS, toChartData, toLevels, type PowerUnit } from './summaryCharts'
import { useTableChoices } from './tableChoices'

/** As in the team radar. */
const SERIES = POWER_RADAR.series.map((s) => s.request)

const NOTHING_HIDDEN: LegendChoice = { hidden: [], looks: {} }

type PeriodType = Exclude<Granularity, 'range'>
const PERIOD_TYPES: { value: PeriodType; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'year', label: 'Year' },
]

/** One rider's best powers at 10 durations, with a line and a table row per period: the rider against themselves. */
export function RiderPowerRadar({ title }: { title: string }) {
  const { dates } = useRiders()
  const riders = useChartRiders()
  const [unit, setUnit] = useState<PowerUnit>('W/kg')
  const [granularity, setGranularity] = useState<PeriodType>('month')
  const [riderId, setRiderId] = useState<number | null>(null)

  // The rider stays until they leave the selection, then the first one who is still selected follows.
  if (riders.length > 0 && !riders.some((r) => r.riderId === riderId)) setRiderId(riders[0].riderId)
  const rider = riders.find((r) => r.riderId === riderId)

  const powers = useSummary(granularity, SERIES, dates, rider ? [rider.riderId] : [])
  const levels = useBenchmarks()
  const tableChoices = useTableChoices()

  // What the user turned off counts for these lines only. Others start with the latest ones on.
  const linesKey = [riderId, granularity, dates.start, dates.end].join(' ')
  const [choice, setChoice] = useState<{ key: string; legend: LegendChoice | null }>({ key: linesKey, legend: null })
  if (choice.key !== linesKey) setChoice({ key: linesKey, legend: null })

  const all = useMemo(() => {
    // While another rider loads, the last answer is still about the one before.
    if (!powers.summary?.results.some((r) => r.rider_id === rider?.riderId)) return null
    return toPeriodLines(powers.summary, rider!.riderId, granularity)
  }, [powers.summary, rider, granularity])
  const shown = useMemo(() => {
    if (!all || !levels.benchmarks) return null
    const [data, watts] = [unit, 'W' as const].map((u) => toChartData(POWER_RADAR, all.summary, u))
    const lines = all.lines.filter((line) => hasData(data, line.riderId))
    const withoutPower = all.lines.filter((line) => !hasData(watts, line.riderId))
    const withPower = all.lines.filter((line) => hasData(watts, line.riderId))
    const withoutWeight = withPower.filter((line) => !hasData(data, line.riderId))
    // From the watts, so that W/kg starts with the same periods.
    const startHidden = firstHidden(withPower)
    return {
      data: { ...data, levels: toLevels(levels.benchmarks, unit) },
      lines,
      withPower,
      withoutPower,
      withoutWeight,
      start: { hidden: startHidden, looks: {} },
    }
  }, [all, levels.benchmarks, unit])

  const { hidden, looks } = choice.legend ?? shown?.start ?? NOTHING_HIDDEN
  const lines = useMemo(() => withLooks(shown?.lines ?? [], looks), [shown, looks])
  const notes = shown
    ? [
        shownText(
          shown.withPower,
          lines.filter((line) => !hidden.includes(line.riderId)).map((line) => line.riderId),
          granularity,
        ),
        missingText('No power data', shown.withoutPower, all!.lines.length, granularity),
        missingText('No weight for W/kg', shown.withoutWeight, all!.lines.length, granularity),
      ].filter((note) => note !== null)
    : []

  function toggle(id: number) {
    setChoice((last) => ({ key: linesKey, legend: toggleLine(last.legend ?? shown!.start, shown!.withPower, id) }))
  }

  function retry() {
    if (powers.error) powers.retry()
    if (levels.error) levels.retry()
  }

  const name = rider?.name ?? ''
  const subtitle = `Best of each ${granularity}, against the benchmark levels · ${unit}`
  return (
    <ChartCard
      title={title}
      subtitle={rider ? `${name} · ${subtitle}` : subtitle}
      dates={dates}
      kind="radar"
      // Without any line the card would still be loading. With the empty ones it says that there is no data.
      riders={lines.length > 0 ? lines : (all?.lines ?? [])}
      data={shown?.data ?? null}
      error={powers.error ?? levels.error}
      onRetry={retry}
      settings={[
        {
          label: 'Select Cyclist',
          value: String(riderId ?? ''),
          choices: riders.map((r) => ({ value: String(r.riderId), label: r.name })),
          onChange: (value) => setRiderId(Number(value)),
        },
        {
          label: 'Lines per',
          value: granularity,
          choices: PERIOD_TYPES,
          onChange: (value) => setGranularity(value as PeriodType),
        },
        { label: 'Power', value: unit, choices: POWER_UNITS, onChange: (value) => setUnit(value as PowerUnit) },
      ]}
      hidden={hidden}
      onToggle={toggle}
      legendLabel={PERIOD_TYPES.find((p) => p.value === granularity)!.label + 's'}
      drawingOf={`${name} by ${granularity}`}
      emptyText={
        shown && shown.withPower.length > 0
          ? `${name} has power data for these dates, but no weight for W/kg. Choose Absolute (W) in the settings.`
          : `${name} has no power data in ${unit} for these dates`
      }
      notes={notes}
      fileTitle={`${title} - ${name} by ${granularity}`}
    >
      {shown?.data.kind === 'radar' && (
        <PowerTable data={shown.data} levels={shown.data.levels} riders={lines} choices={tableChoices} />
      )}
    </ChartCard>
  )
}
