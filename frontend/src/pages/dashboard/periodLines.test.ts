import { expect, test } from 'vitest'
import { buildTable } from '../../charts/export/table'
import { toCsv } from '../../charts/export/csv'
import { result } from '../../test/chartData'
import { firstHidden, shownText, toggleLine, toPeriodLines, withLooks, type LegendChoice } from './periodLines'

const days = (count: number) => Array.from({ length: count }, (_, i) => `day ${i}`)

test('the first 16 lines, and seven in a row anywhere, never differ only by colour; no mark repeats within 32', () => {
  const { lines } = toPeriodLines({ periods: days(130), results: [result(1, 0, days(130).map(() => 1))] }, 1, 'day')
  const markAndDash = lines.map(({ shape, dash }) => `${shape} ${dash}`)
  const looks = lines.map(({ color, shape, dash }) => `${color} ${shape} ${dash}`)
  for (let i = 0; i + 7 <= lines.length; i++) expect(new Set(markAndDash.slice(i, i + 7)).size).toBe(7)
  expect(new Set(markAndDash.slice(0, 16)).size).toBe(16)
  expect(new Set(lines.slice(0, 32).map(markOf)).size).toBe(32)
  expect(new Set(looks.slice(0, 128)).size).toBe(128)
})

test('periods without data take no look from the others', () => {
  const { lines } = toPeriodLines({ periods: days(3), results: [result(1, 0, [1, null, 1])] }, 1, 'day')
  expect([lines[0].color, lines[2].color]).toEqual([0, 1])
})

test('files name the periods, as real dates, and only the chosen rider is in them', async () => {
  const answer = { periods: ['2023-12-01', '2024-01-01'], results: [result(1, 0, [900, null]), result(2, 0, [1, 2])] }
  const { summary, lines } = toPeriodLines(answer, 1, 'month')
  const table = buildTable({ kind: 'radar', summary, metrics: [{ name: '5 s', unit: 'W' }] }, lines)
  const heading = { title: 'T', subtitle: 'Ada', dates: { start: '2023-12-01', end: '2024-01-31' } }
  expect(table.columns).toEqual(['Month', '5 s [W]'])
  expect(await toCsv(heading, table).text()).toContain('Month,5 s [W]\r\n2023-12-01,900\r\n2024-01-01,\r\n')
})

/** That many days, all with data. */
const linesOf = (count: number) =>
  toPeriodLines({ periods: days(count), results: [result(1, 0, days(count).map(() => 1))] }, 1, 'day').lines
const markOf = ({ color, shape }: { color: number; shape: number }) => `${color} ${shape}`

test('in any order, up to 16 lines that are on differ in marker or dashes and up to 32 in mark, and none changes', () => {
  const lines = linesOf(200)
  let choice: LegendChoice = { hidden: lines.map((l) => l.riderId), looks: {} }
  const on = () => withLooks(lines, choice.looks).filter((l) => !choice.hidden.includes(l.riderId))
  for (let i = 0; i < 32; i++) {
    const before = on()
    choice = toggleLine(choice, lines, (i * 32 + Math.floor(i / 6)) % 200) // most have the same first mark
    expect(on()).toHaveLength(i + 1)
    expect(on()).toEqual(expect.arrayContaining(before))
    expect(new Set(on().map(markOf)).size).toBe(i + 1)
    expect(new Set(on().map(({ shape, dash }) => `${shape} ${dash}`)).size).toBe(Math.min(i + 1, 16))
  }
  const next = lines.find((l) => choice.hidden.includes(l.riderId))!
  choice = toggleLine(choice, lines, next.riderId) // no mark is left: it is still turned on
  expect(on()).toHaveLength(33)
})

test('twelve months keep their looks when all are turned on, and 01 and 12 do not differ only by colour', () => {
  const year = linesOf(12)
  let choice: LegendChoice = { hidden: firstHidden(year), looks: {} }
  for (const { riderId } of year.slice(0, 6)) choice = toggleLine(choice, year, riderId)
  expect(choice).toEqual({ hidden: [], looks: {} })
  expect([year[0].shape, year[0].dash]).not.toEqual([year[11].shape, year[11].dash])
})

test('a line that was off while its mark was taken gets another', () => {
  const many = linesOf(40)
  let choice: LegendChoice = { hidden: many.slice(1).map((l) => l.riderId), looks: {} } // only line 0 is on
  for (const id of [0, 32, 0]) choice = toggleLine(choice, many, id)
  expect(Object.keys(choice.looks)).toEqual(['0'])
  expect(markOf(choice.looks[0])).not.toBe(markOf(many[32]))
})

test('the text about what is shown is true for every choice', () => {
  const lines = linesOf(12)
  const text = (...on: number[]) => shownText(lines, on, 'week')
  expect(text(...lines.map((l) => l.riderId))).toBe('Showing all 12 weeks with power')
  expect(text(9, 10, 11)).toBe('Showing the latest 3 of 12 weeks with power')
  expect(text(0, 10, 11)).toBe('Showing 3 of 12 weeks with power')
  expect(text()).toBe('Showing none of 12 weeks with power')
  expect(shownText(lines.slice(6), [], 'week')).toBeNull()
})
