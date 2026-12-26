import type { Granularity, SummaryResult } from '../../api'
import { toggled, type ChartLine } from '../../charts/chartData'
import { periodName } from '../../lib/dates'
import { RIDER_COLORS, RIDER_SHAPES } from '../../riders/state'

type Look = Pick<ChartLine, 'color' | 'shape' | 'dash'>

/** With more periods than this, only the latest ones are on at first. */
const FIRST_SHOWN = 6

/** One rider's periods, turned into what a chart draws for riders: a line each, and one value per series. */
export function toPeriodLines({ periods, results }: SummaryResult, riderId: number, granularity: Granularity) {
  const own = results.filter((r) => r.rider_id === riderId)
  const summary: SummaryResult = {
    periods: periods.slice(0, 1),
    results: periods.flatMap((_, i) => own.map((r) => ({ ...r, rider_id: i, values: [r.values[i]] }))),
  }
  let count = 0
  const lines = periods.map((day, i): ChartLine => ({
    riderId: i,
    name: periodName(day, granularity),
    period: { day, granularity },
    // Periods without data take no look, so the lines that are drawn follow each other.
    ...lookOf(own.some((r) => r.values[i] !== null) ? count++ : count),
  }))
  return { summary, lines }
}

/**
 * Follows the line's place in the range, not what is on in the legend. The first 16 lines, and any seven in a row, all
 * differ in marker or dashes, not only in colour. Colour and marker together repeat after 32, a whole look after 128.
 */
export function lookOf(i: number): Look {
  const color = i % RIDER_COLORS
  const round = Math.floor(i / RIDER_COLORS)
  const shape = (i + round) % RIDER_SHAPES
  const dash = (shape + Math.floor(color / RIDER_SHAPES) + 2 * round + Math.floor(round / RIDER_SHAPES)) % RIDER_SHAPES
  return { color, shape, dash }
}

const ALL_LOOKS = Array.from({ length: RIDER_COLORS * RIDER_SHAPES * RIDER_SHAPES }, (_, i) => lookOf(i))

/** The ids that start off in the legend. */
export const firstHidden = (lines: ChartLine[]): number[] => lines.slice(0, -FIRST_SHOWN).map((line) => line.riderId)

/** What the user changed in the legend: who is off, and the lines that got another look. */
export type LegendChoice = { hidden: number[]; looks: Record<number, Look> }

export const withLooks = (lines: ChartLine[], looks: LegendChoice['looks']): ChartLine[] =>
  lines.map((line) => ({ ...line, ...looks[line.riderId] }))

/**
 * A click on a period in the legend. A period that is turned on gets a free look when its own clashes with a line that is
 * on, so up to 16 lines differ in marker or dashes, and up to 32 in colour or marker. With more they repeat. The lines
 * that are on never change. `lines` are all that can be on.
 */
export function toggleLine({ hidden, looks }: LegendChoice, lines: ChartLine[], id: number): LegendChoice {
  const next = toggled(hidden, id)
  if (next.includes(id)) return { hidden: next, looks }
  const all = withLooks(lines, looks)
  const line = all.find((l) => l.riderId === id)!
  const on = all.filter((l) => !hidden.includes(l.riderId))
  /** 2: a line that is on has the same mark in the legend. 1: one differs only by colour. 0: free. */
  const clash = (look: Look) =>
    on.some((l) => l.shape === look.shape && l.color === look.color) ? 2
    : on.some((l) => l.shape === look.shape && l.dash === look.dash) ? 1
    : 0
  const sameColor = (look: Look) => on.filter((l) => l.color === look.color).length
  const [better] = ALL_LOOKS.filter((look) => clash(look) < clash(line)).toSorted(
    (a, b) => clash(a) - clash(b) || sameColor(a) - sameColor(b),
  )
  return { hidden: next, looks: better ? { ...looks, [id]: better } : looks }
}

/**
 * "Showing the latest 6 of 12 months with power". null when there are so few periods that all start on.
 * `lines` are the periods with power, `on` the ones that are drawn.
 */
export function shownText(lines: ChartLine[], on: number[], granularity: Granularity): string | null {
  if (lines.length <= FIRST_SHOWN) return null
  const isOn = (line: ChartLine) => on.includes(line.riderId)
  const count = lines.filter(isOn).length
  const total = `${lines.length} ${granularity}s with power`
  if (count === lines.length) return `Showing all ${total}`
  if (count === 0) return `Showing none of ${total}`
  return `Showing ${lines.slice(-count).every(isOn) ? 'the latest ' : ''}${count} of ${total}`
}

/** "No power data: 02/2024", or "No power data on 42 of 90 days". null when no period is missing. */
export function missingText(what: string, missing: ChartLine[], total: number, granularity: Granularity): string | null {
  if (missing.length === 0) return null
  if (granularity === 'day') return `${what} on ${missing.length} of ${total} days`
  if (granularity === 'week') return `${what} in ${missing.length} of ${total} weeks`
  return `${what}: ${missing.map((line) => line.name).join(', ')}`
}
