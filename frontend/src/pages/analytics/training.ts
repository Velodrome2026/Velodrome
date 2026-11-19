import type { Rider, TrainingWeek } from '../../api'
import type { ChartOption } from '../../charts/Chart'
import type { ChartTokens } from '../../charts/theme'
import { tooltipRow, tooltipTitle } from '../../charts/tooltip'
import { escapeHtml, formatDate, formatNumber, plural } from '../../lib/format'
import { barRowsOption, type BarRow } from './barRows'

export type TeamFilter = 'all' | 'main' | 'development'

export type Measure = 'hours' | 'tss'

export const MEASURES: Record<Measure, { label: string; unit: string; decimals: number }> = {
  hours: { label: 'Hours', unit: 'h', decimals: 0 },
  tss: { label: 'TSS', unit: '', decimals: 0 },
}

const withUnit = (value: number, measure: Measure) => {
  const m = MEASURES[measure]
  return `${formatNumber(value, m.decimals)}${m.unit ? ` ${m.unit}` : ''}`
}

/** The season's riders on the chosen team (a rider who moved counts for the team at season end). */
export const ridersOf = (riders: Rider[], team: TeamFilter) => (team === 'all' ? riders : riders.filter((r) => r.role === team))

/** The number strip's rider figures. Totals are 0 when nobody rode; that is a count, not a gap. */
export function trainingTotals(riders: Rider[]) {
  return {
    riders: riders.length,
    withRides: riders.filter((r) => r.rides > 0).length,
    rides: riders.reduce((sum, r) => sum + r.rides, 0),
    hours: riders.reduce((sum, r) => sum + (r.hours ?? 0), 0),
  }
}

// --- Team training per week --------------------------------------------------------------------

export function weeklyRows(weeks: TrainingWeek[], measure: Measure): BarRow[] {
  return [
    { name: MEASURES[measure].label, values: weeks.map((w) => w[measure]), height: 150 },
    { name: 'Riders who rode', values: weeks.map((w) => w.riders), height: 64 },
  ]
}

/**
 * One axis label per month: the first week that starts in it. The season's first week often starts
 * in the December before (it holds 1 January); it gets no label, so the axis runs Jan to Dec.
 */
export function startsMonth(weeks: TrainingWeek[], i: number): boolean {
  if (i === 0) return weeks.length < 2 || weeks[0].start.slice(0, 4) === weeks[1].start.slice(0, 4)
  return weeks[i].start.slice(5, 7) !== weeks[i - 1].start.slice(5, 7)
}

/** Team hours (or TSS) per week, and under it how many riders rode that week. */
export function weeklyTrainingOption(weeks: TrainingWeek[], measure: Measure, t: ChartTokens): ChartOption {
  return barRowsOption({
    categories: weeks.map((w) => w.start),
    rows: weeklyRows(weeks, measure),
    label: {
      show: (i) => startsMonth(weeks, i),
      text: (start) => new Date(start).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }),
    },
    tooltip: (i) => {
      const w = weeks[i]
      if (!w) return ''
      return (
        tooltipTitle(`Week of ${formatDate(w.start)}`) +
        tooltipRow('Hours', `${formatNumber(w.hours)} h`) +
        tooltipRow('TSS', formatNumber(w.tss)) +
        tooltipRow('Rides', formatNumber(w.rides)) +
        tooltipRow('Riders who rode', formatNumber(w.riders))
      )
    },
    t,
  })
}

/** One sentence for screen readers. */
export function weeklySummary(weeks: TrainingWeek[], measure: Measure): string {
  const active = weeks.filter((w) => w.rides > 0)
  if (!active.length) return 'No rides this season.'
  const label = MEASURES[measure].label
  const top = active.reduce((a, b) => (b[measure] > a[measure] ? b : a))
  const average = active.reduce((sum, w) => sum + w[measure], 0) / active.length
  const most = active.reduce((a, b) => (b.riders > a.riders ? b : a))
  return (
    `${label} per week for the team: ${plural(active.length, 'week')} with rides, average ${withUnit(average, measure)}, ` +
    `highest ${withUnit(top[measure], measure)} in the week of ${formatDate(top.start)}. ` +
    `At most ${plural(most.riders, 'rider')} rode in one week.`
  )
}

// --- Rider training volume ---------------------------------------------------------------------

export type RankedRider = { id: number; name: string; value: number; rides: number }

/** Riders with rides, most hours (or TSS) first. Riders with no value for the measure are left out. */
export function rankRiders(riders: Rider[], measure: Measure): RankedRider[] {
  return riders
    .flatMap((r) => {
      const value = r[measure]
      return value !== null && value > 0 ? [{ id: r.id, name: r.name, value, rides: r.rides }] : []
    })
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name))
}

const BAR_STEP = 24 // one rider's bar and the gap under it

export const riderVolumeHeight = (riders: number) => riders * BAR_STEP + 36

/** One horizontal bar per rider, longest at the top. */
export function riderVolumeOption(ranked: RankedRider[], measure: Measure, t: ChartTokens): ChartOption {
  return {
    grid: { top: 4, bottom: 4, left: 8, right: 24, containLabel: true },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: t.band } },
      formatter: (params: { dataIndex: number }[]) => {
        const r = ranked[params[0]?.dataIndex ?? 0]
        if (!r) return ''
        return (
          tooltipTitle(escapeHtml(r.name)) +
          tooltipRow(MEASURES[measure].label, withUnit(r.value, measure)) +
          tooltipRow('Rides', formatNumber(r.rides))
        )
      },
    },
    xAxis: { type: 'value', position: 'top', splitNumber: 4, axisLabel: { hideOverlap: true, formatter: (v: number) => formatNumber(v) } },
    yAxis: {
      type: 'category',
      inverse: true, // the first rider at the top
      data: ranked.map((r) => r.name),
      axisLabel: { color: t.text, fontSize: 12 },
    },
    series: [
      {
        type: 'bar',
        name: MEASURES[measure].label,
        barWidth: 14,
        data: ranked.map((r) => r.value),
        cursor: 'pointer',
        itemStyle: { color: t.neutral, borderRadius: [0, 2, 2, 0] },
        emphasis: { itemStyle: { color: t.accent } },
      },
    ],
  }
}

export function riderVolumeSummary(ranked: RankedRider[], measure: Measure): string {
  if (!ranked.length) return 'No rides this season.'
  const label = MEASURES[measure].label
  const first = ranked[0]
  const last = ranked[ranked.length - 1]
  const middle = ranked[Math.floor(ranked.length / 2)]
  return (
    `${label} per rider, ${plural(ranked.length, 'rider')}: most ${first.name} with ${withUnit(first.value, measure)}, ` +
    `middle ${withUnit(middle.value, measure)}, least ${last.name} with ${withUnit(last.value, measure)}.`
  )
}
