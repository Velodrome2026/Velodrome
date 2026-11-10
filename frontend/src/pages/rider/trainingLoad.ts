import type { FormZone, LoadDay } from '../../api'
import type { ChartOption } from '../../charts/Chart'
import type { ChartTokens } from '../../charts/theme'
import { formatDate, formatNumber, formatSigned } from '../../lib/format'

/** Form zones, low to high, in plain words (TrainingPeaks' usual bands). */
export const ZONES: { key: FormZone; label: string; from: number | null; to: number | null; meaning: string }[] = [
  { key: 'very_tired', label: 'Very tired', from: null, to: -30, meaning: 'high risk of overreaching' },
  { key: 'building', label: 'Building', from: -30, to: -10, meaning: 'productive training load' },
  { key: 'neutral', label: 'Neutral', from: -10, to: 5, meaning: 'neither building nor fresh' },
  { key: 'fresh', label: 'Fresh', from: 5, to: 25, meaning: 'ready to race' },
  { key: 'losing_fitness', label: 'Losing fitness', from: 25, to: null, meaning: 'rested long enough that fitness drops' },
]

export const zoneOf = (key: FormZone) => ZONES.find((z) => z.key === key)!

export function zoneColor(key: FormZone, t: ChartTokens): string {
  return { very_tired: t.dangerSoft, building: t.successSoft, neutral: 'transparent', fresh: t.infoSoft, losing_fitness: t.warningSoft }[key]
}

const TOP = 34
const UPPER = 200
const GAP = 34
const LOWER = 110
export const LOAD_HEIGHT = TOP + UPPER + GAP + LOWER + 34

function row(color: string, label: string, value: string) {
  return (
    `<div style="display:flex;align-items:center;gap:8px;min-width:170px">` +
    `<span style="width:14px;height:3px;border-radius:2px;background:${color}"></span><span style="flex:1">${label}</span>` +
    `<strong style="font-variant-numeric:tabular-nums">${value}</strong></div>`
  )
}

/**
 * Fitness and fatigue on top; form below, on the same dates, over its zones. Two rows instead of
 * one chart so form's zones never shade the fitness lines.
 */
export function trainingLoadOption(days: LoadDay[], t: ChartTokens): ChartOption {
  const dates = days.map((d) => d.date)
  const forms = days.map((d) => d.form)
  const low = Math.min(-40, ...forms)
  const high = Math.max(35, ...forms)
  const step = Math.max(35, ...forms) - Math.min(-40, ...forms) > 120 ? 40 : 20
  const yFrom = Math.floor(low / step) * step
  const yTo = Math.ceil(high / step) * step

  const zoneAreas = ZONES.filter((z) => z.key !== 'neutral').map((z) => [
    { yAxis: z.from ?? yFrom, itemStyle: { color: zoneColor(z.key, t) }, name: z.label },
    { yAxis: z.to ?? yTo },
  ])

  return {
    animation: false,
    legend: { data: ['Fitness', 'Fatigue', 'Form'] },
    grid: [
      // Room on the right for the zone names, outside the plot so they never cover the line.
      { left: 48, right: 96, top: TOP, height: UPPER },
      { left: 48, right: 96, top: TOP + UPPER + GAP, height: LOWER },
    ],
    axisPointer: { link: [{ xAxisIndex: 'all' }], lineStyle: { color: t.accent }, label: { show: false } },
    tooltip: {
      trigger: 'axis',
      formatter: (params: { dataIndex: number }[]) => {
        const d = days[params[0]?.dataIndex ?? 0]
        if (!d) return ''
        const zone = ZONES.find((z) => (z.from === null || d.form >= z.from) && (z.to === null || d.form < z.to))!
        const tss = d.tss ? `${formatNumber(d.tss)}${d.estimated_tss ? ' (estimated)' : ''}` : 'Rest day'
        return (
          `<div style="margin-bottom:6px;font-weight:600">${formatDate(d.date)}</div>` +
          row(t.metricFitness, 'Fitness', formatNumber(d.fitness)) +
          row(t.metricFatigue, 'Fatigue', formatNumber(d.fatigue)) +
          row(t.metricForm, 'Form', `${formatSigned(Math.round(d.form))}, ${zone.label.toLowerCase()}`) +
          `<div style="margin-top:6px;color:${t.textMuted}">TSS that day: ${tss}</div>`
        )
      },
    },
    xAxis: [0, 1].map((i) => ({
      type: 'category',
      gridIndex: i,
      data: dates,
      boundaryGap: false,
      axisTick: { show: false },
      axisLine: { lineStyle: { color: t.borderStrong } },
      axisLabel: {
        show: i === 1,
        hideOverlap: true, // narrow screens drop month labels that would collide
        color: t.axis,
        interval: (index: number) => dates[index].endsWith('-01'),
        formatter: (v: string) => new Date(v).toLocaleDateString('en-GB', { month: 'short' }),
      },
      splitLine: { show: false },
    })),
    yAxis: [
      {
        type: 'value', gridIndex: 0, min: 0, splitNumber: 4,
        axisLabel: { color: t.axis, formatter: (v: number) => formatNumber(v) },
      },
      {
        type: 'value', gridIndex: 1, min: yFrom, max: yTo, interval: step,
        name: 'Form', nameLocation: 'end', nameGap: 8,
        nameTextStyle: { align: 'left', color: t.textMuted, padding: [0, 0, 0, -48] },
        axisLabel: { color: t.axis, formatter: (v: number) => formatSigned(v) },
        splitLine: { show: false },
      },
    ],
    series: [
      { type: 'line', name: 'Fitness', xAxisIndex: 0, yAxisIndex: 0, data: days.map((d) => d.fitness), showSymbol: false, lineStyle: { color: t.metricFitness, width: 2.25 }, itemStyle: { color: t.metricFitness } },
      { type: 'line', name: 'Fatigue', xAxisIndex: 0, yAxisIndex: 0, data: days.map((d) => d.fatigue), showSymbol: false, lineStyle: { color: t.metricFatigue, width: 1.5 }, itemStyle: { color: t.metricFatigue } },
      {
        type: 'line', name: 'Form', xAxisIndex: 1, yAxisIndex: 1, data: forms, showSymbol: false,
        lineStyle: { color: t.metricForm, width: 1.5 }, itemStyle: { color: t.metricForm },
        markArea: { silent: true, label: { show: true, position: 'right', distance: 8, color: t.textMuted, fontSize: 11 }, data: zoneAreas },
        markLine: { silent: true, symbol: 'none', label: { show: false }, lineStyle: { color: t.borderStrong, type: 'solid', width: 1 }, data: [{ yAxis: 0 }] },
      },
    ].map((s) => ({ ...s, emphasis: { disabled: true } })),
  }
}

export function loadSummary(days: LoadDay[]): string {
  if (!days.length) return 'No training load this season.'
  const peak = days.reduce((a, b) => (b.fitness > a.fitness ? b : a))
  const end = days[days.length - 1]
  return (
    `Training load: fitness peaked at ${formatNumber(peak.fitness)} on ${formatDate(peak.date)}; ` +
    `on ${formatDate(end.date)} fitness ${formatNumber(end.fitness)}, fatigue ${formatNumber(end.fatigue)}, form ${formatSigned(Math.round(end.form))}.`
  )
}
