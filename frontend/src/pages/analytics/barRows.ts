import type { ChartOption } from '../../charts/Chart'
import type { ChartTokens } from '../../charts/theme'
import { formatNumber } from '../../lib/format'

/** One measure of a bar-rows chart: its own row and its own scale. */
export type BarRow = { name: string; values: number[]; height: number }

const TOP = 26 // room for the first row's name
const GAP = 34 // between rows: the next row's name sits here
const BOTTOM = 26 // the shared axis labels
const LEFT = 48
const RIGHT = 16

export const barRowsHeight = (rows: BarRow[]) =>
  TOP + rows.reduce((sum, r) => sum + r.height, 0) + GAP * (rows.length - 1) + BOTTOM

type Args = {
  /** What the bars stand on: one entry per bar, the same for every row. */
  categories: string[]
  rows: BarRow[]
  /** Which categories get an axis label, and its text. */
  label: { show: (index: number) => boolean; text: (category: string) => string }
  tooltip: (index: number) => string
  t: ChartTokens
}

/**
 * Several measures over the same categories as stacked rows of bars on one shared axis: never two
 * y-axes in one plot. Every row is the neutral colour; its name sits above it.
 */
export function barRowsOption({ categories, rows, label, tooltip, t }: Args): ChartOption {
  let top = TOP
  const grids = rows.map((r) => {
    const grid = { left: LEFT, right: RIGHT, top, height: r.height }
    top += r.height + GAP
    return grid
  })
  return {
    grid: grids,
    axisPointer: { link: [{ xAxisIndex: 'all' }] },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: t.band } },
      formatter: (params: { dataIndex: number }[]) => tooltip(params[0]?.dataIndex ?? 0),
    },
    xAxis: rows.map((_, i) => ({
      type: 'category',
      gridIndex: i,
      data: categories,
      axisLabel: {
        show: i === rows.length - 1,
        hideOverlap: true, // narrow screens drop labels that would collide
        interval: (index: number) => label.show(index),
        formatter: label.text,
      },
    })),
    yAxis: rows.map((r, i) => ({
      type: 'value',
      gridIndex: i,
      min: 0,
      minInterval: 1,
      splitNumber: r.height < 80 ? 1 : 4, // a short row has room for two or three labels
      name: r.name,
      nameLocation: 'end',
      nameGap: 8,
      nameTextStyle: { align: 'left', color: t.textMuted, padding: [0, 0, 0, -LEFT] },
      axisLabel: { formatter: (v: number) => formatNumber(v) },
    })),
    series: rows.map((r, i) => ({
      type: 'bar',
      name: r.name,
      xAxisIndex: i,
      yAxisIndex: i,
      barWidth: '62%',
      data: r.values,
      itemStyle: { color: t.neutral },
      emphasis: { itemStyle: { color: t.accent } },
    })),
  }
}
