import { describe, expect, it } from 'vitest'
import type { RiderHealth } from '../../api'
import type { ChartTokens } from '../../charts/theme'
import { escapeHtml } from '../../lib/format'
import { healthOption } from './health'

const tokens = new Proxy({}, { get: () => '#000' }) as ChartTokens

const h = {
  season: 2023,
  cells: [
    { date: '2023-01-02', kind: 'illness', severity: 6, items: ['Fever'], disrupted: true },
    { date: '2023-01-02', kind: 'crash', severity: null, items: ['Crash'], disrupted: null },
    { date: '2023-01-03', kind: 'injury', severity: null, items: ['<b>knee</b>'], disrupted: null },
  ],
} as unknown as RiderHealth

type Opt = { series: { data: number[][] }[]; tooltip: { formatter: (p: { value: number[] }) => string } }

describe('health grid', () => {
  it('colours scored illness and injury days by severity and draws the rest in one colour', () => {
    const o = healthOption(h, tokens) as Opt
    expect(o.series[0].data).toEqual([[1, 0, 6]])
    expect(o.series[1].data).toEqual([[1, 2, 0], [2, 1, 0]])
  })

  it('tooltips show typed text as text, not HTML', () => {
    const o = healthOption(h, tokens) as Opt
    const tip = o.tooltip.formatter({ value: [2, 1, 0] })
    expect(tip).toContain('&lt;b&gt;knee&lt;/b&gt;')
    expect(tip).not.toContain('<b>knee')
    expect(o.tooltip.formatter({ value: [1, 0, 6] })).toContain('Training disrupted')
  })

  it('escapes every HTML character', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;')
  })
})
