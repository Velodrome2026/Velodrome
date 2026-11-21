import type { Compare, ComparePower, CompareRider } from '../../api'
import type { ChartOption } from '../../charts/Chart'
import type { ChartTokens } from '../../charts/theme'
import { escapeHtml, formatDate, formatNumber, formatOrdinal } from '../../lib/format'
import { periodLabel } from './period'

export const MAX_RIDERS = 6

export const DURATION_LABELS: Record<number, string> = { 5: '5 s', 60: '1 min', 300: '5 min', 1200: '20 min' }
const DURATION_ROLES: Record<number, string> = { 5: 'sprint', 60: 'short climb', 300: 'VO2max', 1200: 'threshold' }

/** "1,2,3" from the address -> [1, 2, 3] (at most six, no repeats). */
export function parseRiderIds(value: string | null): number[] {
  const ids = (value ?? '')
    .split(',')
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0)
  return [...new Set(ids)].slice(0, MAX_RIDERS)
}

/** "2nd of 29 on the team"; null when the duration has no place (too few riders or no value). */
export function placeText(p: ComparePower): string | null {
  return p.place === null || p.of === null ? null : `${formatOrdinal(p.place)} of ${formatNumber(p.of)} on the team`
}

/** "#2" for the power table; null exactly when placeText is (the two always show together). */
export const placeShort = (p: ComparePower) => (placeText(p) === null ? null : `#${p.place}`)

/** False when the duration has no places: fewer than five team riders have power there in the period. */
const hasPlaces = (c: Compare, seconds: number) => c.team.some((t) => t.seconds === seconds)

/** "5 s", "1 min": the durations with no places. */
export function durationsWithoutPlaces(c: Compare): string[] {
  return Object.keys(DURATION_LABELS)
    .map(Number)
    .filter((s) => !hasPlaces(c, s))
    .map((s) => DURATION_LABELS[s])
}

/**
 * Power on a radar, one axis per duration: further out is better. Each rider is drawn at their
 * percentile on the team (0 the team's lowest, 100 its best), so the team's middle half is a
 * shaded ring and its median a dashed line, and "above the team" reads as "outside the dashed
 * line". People read the place (#1 = best) in the tooltip and the table, not the percentile.
 *
 * A rider with no place at a duration is drawn at the centre too: ECharts radars can't leave a gap
 * (a missing value is placed at the centre), so an axis with no places says so in its name.
 */
export function radarOption(c: Compare, t: ChartTokens): ChartOption {
  const seconds = Object.keys(DURATION_LABELS).map(Number)
  const ring = (v: number) => seconds.map(() => v)
  return {
    legend: { type: 'scroll', top: 0, left: 0, right: 0, data: c.riders.map((r) => r.name) },
    tooltip: {
      trigger: 'item',
      formatter: (p: { seriesName: string; name: string; color: string; dataIndex: number; seriesIndex: number }) => {
        const rider = c.riders.find((r) => r.name === p.name)
        if (!rider) return ''
        let html = `<div style="margin-bottom:6px;font-weight:600">${escapeHtml(rider.name)}, ${periodLabel(c.period.start, c.period.end)}</div>`
        for (const pt of rider.power) {
          const place = placeText(pt)
          const value = pt.wkg === null ? '–' : `${formatNumber(pt.wkg, 2)} W/kg${place ? `, ${place}` : ''}`
          html += `<div style="display:flex;justify-content:space-between;gap:16px"><span>${DURATION_LABELS[pt.seconds]}</span><strong style="font-variant-numeric:tabular-nums">${value}</strong></div>`
        }
        return html
      },
    },
    radar: {
      center: ['50%', '54%'],
      radius: '50%', // leaves room for the two-line axis names, also on a phone
      startAngle: 90,
      splitNumber: 4,
      indicator: seconds.map((s) => ({
        name: `${DURATION_LABELS[s]}\n${hasPlaces(c, s) ? DURATION_ROLES[s] : 'no places'}`,
        min: 0,
        max: 100,
      })),
      axisName: { color: t.textMuted, fontSize: 12, lineHeight: 16 },
    },
    series: [
      {
        type: 'radar',
        name: 'Team',
        silent: true,
        symbol: 'none',
        z: 1,
        data: [
          { name: 'Team, upper quarter edge', value: ring(75), lineStyle: { width: 0 }, areaStyle: { color: t.band, opacity: 1 } },
          { name: 'Team, lower quarter edge', value: ring(25), lineStyle: { width: 0 }, areaStyle: { color: t.surface, opacity: 1 } },
          { name: 'Team median', value: ring(50), lineStyle: { color: t.neutral, type: 'dashed', width: 1 } },
        ],
      },
      {
        type: 'radar',
        name: 'Riders',
        z: 2,
        symbolSize: 5,
        data: c.riders.map((r, i) => ({
          name: r.name,
          value: r.power.map((p) => p.percentile ?? 0),
          lineStyle: { color: t.series[i], width: 2 },
          itemStyle: { color: t.series[i] },
          areaStyle: { color: t.series[i], opacity: 0.06 },
        })),
      },
    ],
  }
}

export function radarSummary(c: Compare): string {
  return c.riders
    .map((r) => `${r.name}: ${r.power.map((p) => `${DURATION_LABELS[p.seconds]} ${placeText(p) ?? 'no place'}`).join(', ')}`)
    .join('. ')
}

type Row = { label: string; unit?: string; value: (r: CompareRider) => string; hint?: string }
export type RowGroup = { title: string; rows: Row[] }

const n = (v: number | null | undefined, d = 0) => formatNumber(v, d)
const share = (v: number | null) => (v === null ? '–' : `${Math.round(v * 100)}%`)

/** The side-by-side table, grouped like the rider page. */
export const GROUPS: RowGroup[] = [
  {
    title: 'Training',
    rows: [
      { label: 'Rides', value: (r) => n(r.rides) },
      { label: 'Hours', value: (r) => n(r.hours) },
      { label: 'TSS', value: (r) => n(r.tss) },
      {
        label: 'Peak fitness',
        hint: 'Highest fitness (CTL) in the chosen period, built up from the 120 days before it',
        value: (r) => (r.peak_fitness === null ? '–' : `${n(r.peak_fitness)} (${formatDate(r.peak_fitness_date)})`),
      },
    ],
  },
  {
    title: 'Racing (team race form)',
    rows: [
      { label: 'Race days', value: (r) => n(r.race_days) },
      { label: 'Best result', value: (r) => n(r.best_rank) },
      { label: 'DS rating', unit: '/ 5', value: (r) => n(r.ds_score, 1) },
      { label: 'DS: met expectations', value: (r) => share(r.ds_met) },
    ],
  },
  {
    title: 'Wellness and questionnaire',
    rows: [
      { label: 'Resting heart rate', unit: 'bpm', value: (r) => n(r.resting_hr) },
      { label: 'Sleep (device)', unit: 'h', value: (r) => n(r.sleep_hours, 1) },
      {
        label: 'Weight, latest',
        unit: 'kg',
        hint: 'Latest TrainingPeaks weigh-in up to the end of the period, at most 180 days before it starts: the weigh-ins W/kg uses',
        value: (r) => (r.weight_kg === null ? '–' : `${n(r.weight_kg, 1)} (${formatDate(r.weight_date)})`),
      },
      { label: 'Questionnaire days', value: (r) => n(r.answered_days) },
      { label: 'Freshness', unit: '/ 10', value: (r) => n(r.freshness, 1) },
      { label: 'Mood', unit: '/ 10', value: (r) => n(r.mood, 1) },
      { label: 'Coach rating', unit: '/ 10', value: (r) => n(r.coach_rating, 1) },
    ],
  },
  {
    title: 'Health',
    rows: [
      { label: 'Illnesses', value: (r) => n(r.illnesses) },
      { label: 'Injuries', value: (r) => n(r.injuries) },
      { label: 'Crashes', value: (r) => n(r.crashes) },
      { label: 'Training disrupted', unit: 'days', value: (r) => n(r.days_disrupted) },
    ],
  },
]
