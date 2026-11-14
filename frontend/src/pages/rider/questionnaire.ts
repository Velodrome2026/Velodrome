import type { AnswerDay, CoachWeek, QuestionKey, Questionnaire } from '../../api'
import type { ChartOption } from '../../charts/Chart'
import type { ChartTokens } from '../../charts/theme'
import { escapeHtml, formatDate, formatNumber } from '../../lib/format'

/**
 * The seven questions, worded so that 10 is the good end on every row. The database columns are
 * named for the question topic (e.g. stress_level, fatigue_level_today); the answers show that 10
 * means calm and fresh (see src/velodrome/data/questionnaire.py).
 */
export const QUESTIONS: { key: QuestionKey; label: string }[] = [
  { key: 'sleep_quality', label: 'Sleep quality' },
  { key: 'rested', label: 'Rested' },
  { key: 'desire_to_train', label: 'Desire to train' },
  { key: 'freshness', label: 'Freshness' },
  { key: 'mood', label: 'Mood' },
  { key: 'training_satisfaction', label: 'Training satisfaction' },
  { key: 'calm', label: 'Calm (low stress)' },
]
export const COACH_ROW = 'Coach rating'

type Row = { label: string; key: QuestionKey | 'coach' }

export function questionnaireRows(q: Questionnaire): Row[] {
  const rows: Row[] = q.answered_days > 0 ? QUESTIONS.map((x) => ({ label: x.label, key: x.key })) : []
  if (q.coach_weeks.length) rows.push({ label: COACH_ROW, key: 'coach' })
  return rows
}

const ROW = 22
const TOP = 4
const GAP = 10 // between the rider's answers and the coach's row: two different sources
const AXIS = 24
const LABELS = 150 // room for the row names

const answerRows = (rows: Row[]) => rows.filter((r) => r.key !== 'coach')
export const questionnaireHeight = (rows: Row[]) => {
  const answers = answerRows(rows).length
  const coach = rows.length - answers
  return TOP + answers * ROW + (answers && coach ? GAP : 0) + coach * ROW + AXIS
}

/** Every day of the season as "YYYY-MM-DD", so days without an answer stay empty columns. */
export function seasonDates(season: number): string[] {
  const out: string[] = []
  const day = new Date(Date.UTC(season, 0, 1))
  while (day.getUTCFullYear() === season) {
    out.push(day.toISOString().slice(0, 10))
    day.setUTCDate(day.getUTCDate() + 1)
  }
  return out
}

function weekOf(dates: string[], weeks: CoachWeek[]): Map<string, CoachWeek> {
  const byDay = new Map<string, CoachWeek>()
  for (const w of weeks) {
    const start = new Date(`${w.start}T00:00:00Z`)
    for (let i = 0; i < 7; i++) {
      const d = new Date(start)
      d.setUTCDate(start.getUTCDate() + i)
      const key = d.toISOString().slice(0, 10)
      if (dates.length && key >= dates[0] && key <= dates[dates.length - 1]) byDay.set(key, w)
    }
  }
  return byDay
}

const line = (label: string, value: string) =>
  `<div style="display:flex;justify-content:space-between;gap:16px"><span>${label}</span><strong style="font-variant-numeric:tabular-nums">${value}</strong></div>`

function dayTooltip(date: string, day: AnswerDay | undefined, week: CoachWeek | undefined, t: ChartTokens): string {
  let html = `<div style="margin-bottom:6px;font-weight:600">${formatDate(date)}</div>`
  if (day) {
    for (const x of QUESTIONS) html += line(x.label, day[x.key] === null ? '–' : formatNumber(day[x.key], 1))
    const sleep =
      day.sleep_hours === null
        ? null
        : `${formatNumber(day.sleep_hours, 1)} h${day.bedtime && day.wake_time ? `, ${day.bedtime}–${day.wake_time}` : ''}`
    if (sleep) html += `<div style="margin-top:4px;color:${t.textMuted}">Sleep ${sleep}</div>`
    if (day.travel_hours) html += `<div style="color:${t.textMuted}">Travel ${day.travel_hours} h</div>`
  } else {
    html += `<div style="color:${t.textMuted}">No questionnaire answer</div>`
  }
  if (week) {
    html += `<div style="margin-top:6px;font-weight:600">Coach rating, week of ${formatDate(week.start)}</div>`
    for (const r of week.ratings) html += line(escapeHtml(r.coach), `${r.rating}`)
  }
  return html
}

/**
 * A calendar grid: one row per question, one column per day of the season, coloured on the
 * 0–10 scale (red worst, grey 5 = the slider's start, blue best). Coach ratings fill their week.
 */
export function questionnaireOption(q: Questionnaire, rows: Row[], t: ChartTokens): ChartOption {
  const dates = seasonDates(q.season)
  const index = new Map(dates.map((d, i) => [d, i]))
  const byDate = new Map(q.days.map((d) => [d.date, d]))
  const coach = weekOf(dates, q.coach_weeks)

  const answers = answerRows(rows)
  const hasCoach = rows.length > answers.length
  const answerData: [number, number, number][] = []
  answers.forEach((row, y) => {
    for (const d of q.days) {
      const v = d[row.key as QuestionKey]
      if (v !== null && index.has(d.date)) answerData.push([index.get(d.date)!, y, v])
    }
  })
  const coachData: [number, number, number][] = [...coach].map(([date, w]) => [index.get(date)!, 0, w.rating])

  // Up to two grids sharing the day axis: the rider's answers, then the coach's weekly rating.
  const blocks: { labels: string[]; data: [number, number, number][]; top: number }[] = []
  if (answers.length) blocks.push({ labels: answers.map((r) => r.label), data: answerData, top: TOP })
  if (hasCoach)
    blocks.push({ labels: [COACH_ROW], data: coachData, top: TOP + answers.length * ROW + (answers.length ? GAP : 0) })
  const last = blocks.length - 1

  return {
    animation: false,
    // Fixed label room (containLabel off), so both grids line up and keep their full row height.
    grid: blocks.map((b) => ({ left: LABELS, right: 8, top: b.top, height: b.labels.length * ROW, containLabel: false })),
    tooltip: {
      trigger: 'item',
      formatter: (p: { value: [number, number, number] }) => {
        const date = dates[p.value[0]]
        return dayTooltip(date, byDate.get(date), coach.get(date), t)
      },
    },
    xAxis: blocks.map((_, i) => ({
      type: 'category',
      gridIndex: i,
      data: dates,
      axisTick: { show: false },
      axisLine: { show: i === last, lineStyle: { color: t.borderStrong } },
      splitLine: { show: false },
      axisLabel: {
        show: i === last,
        color: t.axis,
        // One label per month, on its first day.
        interval: (n: number) => dates[n].endsWith('-01'),
        formatter: (v: string) => new Date(v).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }),
      },
    })),
    yAxis: blocks.map((b, i) => ({
      type: 'category',
      gridIndex: i,
      inverse: true,
      data: b.labels,
      axisTick: { show: false },
      axisLine: { show: false },
      splitLine: { show: false },
      axisLabel: { color: t.textMuted, fontSize: 12, width: LABELS - 12, overflow: 'truncate' },
    })),
    visualMap: {
      show: false,
      type: 'continuous',
      min: 0,
      max: 10,
      dimension: 2,
      seriesIndex: blocks.map((_, i) => i),
      inRange: { color: [t.scaleLow, t.scaleMid, t.scaleHigh] },
    },
    series: blocks.map((b, i) => ({
      type: 'heatmap',
      name: i === 0 && answers.length ? 'Answers' : COACH_ROW,
      xAxisIndex: i,
      yAxisIndex: i,
      data: b.data,
      itemStyle: { borderWidth: 0 },
      emphasis: { itemStyle: { borderColor: t.text, borderWidth: 1 } },
      progressive: 0,
    })),
  }
}

/** One sentence for screen readers. */
export function questionnaireSummary(q: Questionnaire): string {
  const parts: string[] = []
  if (q.answered_days) {
    const typical = QUESTIONS.map((x) => `${x.label.toLowerCase()} ${formatNumber(q.measures[x.key].median, 1)}`)
    parts.push(`Questionnaire answered on ${q.answered_days} of ${q.season_days} days; typical answers out of 10: ${typical.join(', ')}`)
  }
  if (q.coach_weeks.length)
    parts.push(`coach rating on ${q.coach_weeks.length} weeks, typically ${formatNumber(q.coach_median, 1)} out of 10`)
  return `${parts.join('; ')}.`
}
