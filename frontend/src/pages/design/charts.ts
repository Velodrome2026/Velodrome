// Chart options for the design reference page. The real pages will build theirs the same way.

import type { ChartOption } from '../../charts/Chart'
import type { ChartTokens } from '../../charts/theme'
import { formatDate, formatNumber, formatSigned } from '../../lib/format'
import { DURATIONS, type LoadDay, type WeeklyLoad } from './sampleData'

const durationLabel = (s: number) => (s < 60 ? `${s} s` : s < 3600 ? `${s / 60} min` : `${s / 3600} h`)

function tooltipRow(color: string, label: string, value: string) {
  return (
    `<div style="display:flex;align-items:center;gap:8px;min-width:150px">` +
    `<span style="width:12px;height:3px;border-radius:2px;background:${color}"></span>` +
    `<span style="flex:1">${label}</span>` +
    `<strong style="font-variant-numeric:tabular-nums">${value}</strong></div>`
  )
}

function tooltipTitle(text: string) {
  return `<div style="margin-bottom:6px;font-weight:600">${text}</div>`
}

/** Fitness, fatigue and form over time (the performance management chart). */
export function trainingLoadOption(days: LoadDay[], t: ChartTokens): ChartOption {
  const series = [
    { key: 'fitness', name: 'Fitness', color: t.metricFitness },
    { key: 'fatigue', name: 'Fatigue', color: t.metricFatigue },
    { key: 'form', name: 'Form', color: t.metricForm },
  ] as const
  return {
    legend: { data: series.map((s) => s.name) },
    grid: { top: 36 },
    tooltip: {
      trigger: 'axis',
      formatter: (params: { dataIndex: number }[]) => {
        const d = days[params[0].dataIndex]
        return (
          tooltipTitle(formatDate(d.date)) +
          tooltipRow(t.metricFitness, 'Fitness', formatNumber(d.fitness)) +
          tooltipRow(t.metricFatigue, 'Fatigue', formatNumber(d.fatigue)) +
          tooltipRow(t.metricForm, 'Form', formatSigned(Math.round(d.form)))
        )
      },
    },
    xAxis: {
      type: 'category',
      data: days.map((d) => d.date),
      boundaryGap: false,
      axisLabel: {
        interval: (i: number) => days[i].date.endsWith('-01'),
        formatter: (v: string) => new Date(v).toLocaleDateString('en-GB', { month: 'short' }),
      },
    },
    yAxis: { type: 'value' },
    series: series.map((s) => ({
      type: 'line',
      name: s.name,
      data: days.map((d) => Math.round(d[s.key])),
      lineStyle: { color: s.color, width: s.key === 'form' ? 1.5 : 2 },
      itemStyle: { color: s.color },
      ...(s.key === 'form'
        ? {
            areaStyle: { color: t.band, origin: 0 },
            markLine: {
              silent: true,
              symbol: 'none',
              label: { show: false },
              lineStyle: { color: t.borderStrong, type: 'solid', width: 1 },
              data: [{ yAxis: 0 }],
            },
          }
        : {}),
    })),
  }
}

/** Training stress per week, as bars. */
export function weeklyLoadOption(weeks: WeeklyLoad[], t: ChartTokens): ChartOption {
  const last = weeks.length - 1
  return {
    grid: { top: 16 },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: t.band } },
      formatter: (params: { dataIndex: number }[]) => {
        const w = weeks[params[0].dataIndex]
        return (
          tooltipTitle(`Week of ${formatDate(w.week)}`) +
          tooltipRow(t.metricFitness, 'TSS', formatNumber(w.tss)) +
          tooltipRow('transparent', 'Hours', formatNumber(w.hours, 1))
        )
      },
    },
    xAxis: {
      type: 'category',
      data: weeks.map((w) => w.week),
      axisLabel: {
        interval: 1,
        formatter: (v: string) => new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
      },
    },
    yAxis: { type: 'value', splitNumber: 4 },
    series: [
      {
        type: 'bar',
        name: 'TSS',
        barWidth: '48%',
        data: weeks.map((w, i) => ({
          value: Math.round(w.tss),
          // The current week is drawn lighter: it isn't finished yet.
          itemStyle: { color: t.metricFitness, opacity: i === last ? 0.45 : 0.9 },
        })),
      },
    ],
  }
}

type CurveRider = { name: string; weightKg: number; wkg: number[] }

/** Best power for each duration, for each rider, over the middle half of the team. */
export function powerCurveOption(
  riders: CurveRider[],
  band: { p25: number[]; p75: number[] },
  unit: 'wkg' | 'w',
  t: ChartTokens,
): ChartOption {
  const labels = DURATIONS.map(durationLabel)
  const decimals = unit === 'wkg' ? 1 : 0
  const unitText = unit === 'wkg' ? 'W/kg' : 'W'
  const scale = (r: CurveRider, i: number) => (unit === 'wkg' ? r.wkg[i] : r.wkg[i] * r.weightKg)
  // The band only makes sense in W/kg (riders weigh different amounts).
  const showBand = unit === 'wkg'
  return {
    legend: { data: riders.map((r) => r.name).concat(showBand ? ['Team, middle half'] : []) },
    grid: { top: 36 },
    tooltip: {
      trigger: 'axis',
      formatter: (params: { dataIndex: number }[]) => {
        const i = params[0].dataIndex
        let html = tooltipTitle(`Best ${labels[i]}`)
        riders.forEach((r, k) => {
          html += tooltipRow(t.series[k], r.name, `${formatNumber(scale(r, i), decimals)} ${unitText}`)
        })
        if (showBand) {
          html += tooltipRow(t.bandStrong, 'Team, middle half', `${formatNumber(band.p25[i], 1)}–${formatNumber(band.p75[i], 1)}`)
        }
        return html
      },
    },
    xAxis: { type: 'category', data: labels, boundaryGap: false },
    yAxis: { type: 'value', scale: true },
    series: [
      ...(showBand
        ? [
            { type: 'line', name: 'Team, middle half', stack: 'band', data: band.p25, lineStyle: { opacity: 0 }, itemStyle: { color: t.bandStrong }, silent: true, tooltip: { show: false } },
            {
              type: 'line',
              name: 'Team, middle half',
              stack: 'band',
              data: band.p75.map((v, i) => +(v - band.p25[i]).toFixed(2)),
              lineStyle: { opacity: 0 },
              areaStyle: { color: t.bandStrong },
              itemStyle: { color: t.bandStrong },
              silent: true,
            },
          ]
        : []),
      ...riders.map((r, k) => ({
        type: 'line',
        name: r.name,
        data: DURATIONS.map((_, i) => +scale(r, i).toFixed(decimals)),
        symbol: 'circle',
        symbolSize: 5,
        showSymbol: true,
        lineStyle: { color: t.series[k] },
        itemStyle: { color: t.series[k] },
        z: 3,
      })),
    ],
  }
}
