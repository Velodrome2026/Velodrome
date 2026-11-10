import { describe, expect, it } from 'vitest'
import type { Questionnaire } from '../../api'
import type { ChartTokens } from '../../charts/theme'
import { COACH_ROW, questionnaireHeight, questionnaireOption, questionnaireRows, seasonDates } from './questionnaire'

const tokens = new Proxy({}, { get: () => '#000' }) as ChartTokens

const base: Questionnaire = {
  season: 2023, relation: 'with_team', season_days: 365, names_used: ['A B'], names_to_review: [], answered_days: 1,
  measures: {} as Questionnaire['measures'], satisfaction_blanks: 0, travel_days: 0, travel_hours: 0,
  coach_weeks: [{ start: '2023-12-25', rating: 7, ratings: [{ coach: 'C D', rating: 7 }] }],
  coach_median: 7, questionnaire_ends: '2024-08-14', coach_ends: '2025-01-21',
  days: [{ date: '2023-03-01', sleep_quality: 8, rested: null, desire_to_train: 6, freshness: 4, mood: 7, training_satisfaction: 5, calm: 9, sleep_hours: 8, bedtime: null, wake_time: null, travel_hours: 3 }],
}

type Series = { data: [number, number, number][] }

describe('questionnaire grid', () => {
  it('has a column for every day of the season', () => {
    expect(seasonDates(2023)).toHaveLength(365)
    expect(seasonDates(2024)).toHaveLength(366)
    expect(seasonDates(2024)[59]).toBe('2024-02-29')
  })

  it('puts the coach in a separate strip, filling the rated week within the season', () => {
    const rows = questionnaireRows(base)
    expect(rows.map((r) => r.label).at(-1)).toBe(COACH_ROW)
    const option = questionnaireOption(base, rows, tokens) as { series: Series[]; grid: unknown[] }
    expect(option.grid).toHaveLength(2)
    expect(option.series[0].data).toHaveLength(6) // one answer is null
    expect(option.series[1].data.map((d) => d[0])).toEqual([358, 359, 360, 361, 362, 363, 364]) // 25–31 Dec
    expect(option.series[1].data.every((d) => d[2] === 7)).toBe(true)
    expect(questionnaireHeight(rows)).toBeGreaterThan(questionnaireHeight(rows.slice(0, 7)))
  })

  it('shows only the coach strip when the rider never answered', () => {
    const rows = questionnaireRows({ ...base, answered_days: 0, days: [] })
    expect(rows.map((r) => r.label)).toEqual([COACH_ROW])
  })

  it("tooltip lists the day's answers, travel and the coach's rating", () => {
    const option = questionnaireOption(base, questionnaireRows(base), tokens) as {
      tooltip: { formatter: (p: { value: [number, number, number] }) => string }
    }
    const march1 = option.tooltip.formatter({ value: [59, 0, 8] })
    expect(march1).toContain('Calm (low stress)')
    expect(march1).toContain('Travel 3 h')
    expect(option.tooltip.formatter({ value: [360, 0, 7] })).toContain('C D')
  })
})
