import type { Expectations, RaceList, RaceSummary, TeamRole } from '../../api'
import type { ChartOption } from '../../charts/Chart'
import type { ChartTokens } from '../../charts/theme'
import { tooltipRow, tooltipTitle } from '../../charts/tooltip'
import { formatNumber, formatPercent, plural } from '../../lib/format'
import { metShare } from '../races/races'
import { barRowsOption, type BarRow } from './barRows'

export type RaceMonth = {
  /** "Jan" … "Dec". */
  label: string
  races: number
  wins: number
  podiums: number
  uci_points: number
  expectations: Expectations
}

const MONTH_LABELS = Array.from({ length: 12 }, (_, m) =>
  new Date(Date.UTC(2024, m, 1)).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }),
)

const VERDICTS = ['Below', 'Met', 'Above'] as const

export const ratedDays = (e: Expectations) => e.Below + e.Met + e.Above

/** The season's races totalled per month. A race counts in the month it starts, stage races too. */
export function raceMonths(races: RaceSummary[]): RaceMonth[] {
  const months: RaceMonth[] = MONTH_LABELS.map((label) => ({
    label,
    races: 0,
    wins: 0,
    podiums: 0,
    uci_points: 0,
    expectations: { Below: 0, Met: 0, Above: 0 },
  }))
  for (const race of races) {
    const month = months[Number(race.start.slice(5, 7)) - 1]
    if (!month) continue
    month.races += 1
    month.wins += race.wins
    month.podiums += race.podiums
    month.uci_points += race.uci_points
    for (const v of VERDICTS) month.expectations[v] += race.expectations[v]
  }
  return months
}

/** Why a single-team view holds fewer results than "All": some results have no team. */
export function withoutTeamNote(list: RaceList | undefined, team: TeamRole | null): string | null {
  const n = list?.totals.without_team_rows ?? 0
  if (!team || n === 0) return null
  return (
    `${plural(n, 'result')} ${n === 1 ? 'has' : 'have'} no team (a name not yet matched to a rider, or a rider ` +
    `not on this season's roster) and ${n === 1 ? 'is' : 'are'} left out.`
  )
}

/** What the race panels say when the season has no results. */
export function noRacesText(list: RaceList | undefined, season: number): string {
  if (!list || !list.seasons.length) return 'The race form in the database has no results.'
  if (list.seasons.includes(season)) return 'No results for this team in the race form this season. Try All.'
  return `The race form holds ${Math.min(...list.seasons)} to ${Math.max(...list.seasons)}. Try one of those seasons.`
}

const everyMonth = { show: () => true, text: (label: string) => label }

// --- Race results by month ---------------------------------------------------------------------

export function resultRows(months: RaceMonth[]): BarRow[] {
  return [
    { name: 'UCI points', values: months.map((m) => m.uci_points), height: 110 },
    { name: 'Podiums', values: months.map((m) => m.podiums), height: 50 },
    { name: 'Wins', values: months.map((m) => m.wins), height: 50 },
  ]
}

/** UCI points, podiums and wins per month, as three rows on one month axis. */
export function resultsOption(months: RaceMonth[], t: ChartTokens): ChartOption {
  return barRowsOption({
    categories: months.map((m) => m.label),
    rows: resultRows(months),
    label: everyMonth,
    tooltip: (i) => {
      const m = months[i]
      if (!m) return ''
      return (
        tooltipTitle(m.label) +
        tooltipRow('Races started', formatNumber(m.races)) +
        tooltipRow('UCI points', formatNumber(m.uci_points)) +
        tooltipRow('Podiums', formatNumber(m.podiums)) +
        tooltipRow('Wins', formatNumber(m.wins))
      )
    },
    t,
  })
}

export function resultsSummary(months: RaceMonth[]): string {
  const raced = months.filter((m) => m.races > 0)
  if (!raced.length) return 'No race results this season.'
  const points = raced.reduce((sum, m) => sum + m.uci_points, 0)
  const wins = raced.reduce((sum, m) => sum + m.wins, 0)
  const podiums = raced.reduce((sum, m) => sum + m.podiums, 0)
  const best = raced.reduce((a, b) => (b.uci_points > a.uci_points ? b : a))
  return (
    `Race results by month: ${formatNumber(points)} UCI points, ${plural(podiums, 'podium')} and ${plural(wins, 'win')} ` +
    `over ${plural(raced.length, 'month')} with races. Most points in ${best.label}: ${formatNumber(best.uci_points)}.`
  )
}

// --- DS expectations ---------------------------------------------------------------------------

const VERDICT_LABELS: Record<(typeof VERDICTS)[number], string> = {
  Below: 'Below expectations',
  Met: 'Met expectations',
  Above: 'Above expectations',
}

export const verdictColors = (t: ChartTokens): Record<(typeof VERDICTS)[number], string> => ({
  Below: t.scaleLow,
  Met: t.scaleMid,
  Above: t.scaleHigh,
})

/** Rider race-days per month by the DS's verdict, stacked: below at the bottom, above on top. */
export function expectationsOption(months: RaceMonth[], t: ChartTokens): ChartOption {
  const colors = verdictColors(t)
  return {
    // Square swatches: the theme's thin line is too little of the pale middle colour to see.
    // One word each, so the key stays on one line on a phone; the panel title says what they are.
    legend: { data: [...VERDICTS], itemWidth: 10, itemHeight: 10 },
    grid: { top: 36, bottom: 4, left: 8, right: 16, containLabel: true },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: t.band } },
      formatter: (params: { dataIndex: number }[]) => {
        const m = months[params[0]?.dataIndex ?? 0]
        if (!m) return ''
        const rated = ratedDays(m.expectations)
        if (!rated) return tooltipTitle(m.label) + `<div style="color:${t.textMuted}">No rated race days</div>`
        return (
          tooltipTitle(m.label) +
          [...VERDICTS].reverse().map((v) => tooltipRow(VERDICT_LABELS[v], formatNumber(m.expectations[v]), colors[v])).join('') +
          `<div style="margin-top:6px;color:${t.textMuted}">Met or above: ${formatPercent(metShare(m.expectations))} of ${plural(rated, 'rated rider-day')}</div>`
        )
      },
    },
    xAxis: { type: 'category', data: months.map((m) => m.label) },
    yAxis: { type: 'value', min: 0, minInterval: 1, splitNumber: 4, axisLabel: { formatter: (v: number) => formatNumber(v) } },
    series: VERDICTS.map((v) => ({
      type: 'bar',
      name: v,
      stack: 'verdicts',
      barWidth: '62%',
      // No bar part for a count of 0: a zero-height part would still draw its edge.
      data: months.map((m) => m.expectations[v] || null),
      // A thin surface-coloured edge keeps the three parts of a bar apart.
      itemStyle: { color: colors[v], borderColor: t.surface, borderWidth: 1, borderRadius: 0 },
      emphasis: { disabled: true },
    })),
  }
}

export function expectationsSummary(months: RaceMonth[]): string {
  const total: Expectations = { Below: 0, Met: 0, Above: 0 }
  for (const m of months) for (const v of VERDICTS) total[v] += m.expectations[v]
  const rated = ratedDays(total)
  if (!rated) return 'No DS ratings this season.'
  const withRatings = months.filter((m) => ratedDays(m.expectations) > 0)
  const weakest = withRatings.reduce((a, b) => ((metShare(b.expectations) ?? 1) < (metShare(a.expectations) ?? 1) ? b : a))
  return (
    `DS expectations by month: of ${plural(rated, 'rated rider-day')}, ${formatNumber(total.Above)} above, ` +
    `${formatNumber(total.Met)} met and ${formatNumber(total.Below)} below expectations. ` +
    `Lowest share met or above in ${weakest.label}: ${formatPercent(metShare(weakest.expectations))}.`
  )
}
