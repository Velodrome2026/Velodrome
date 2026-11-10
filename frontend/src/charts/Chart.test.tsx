import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// ECharts draws into the DOM, which jsdom can't lay out; check the wiring instead.
const chart = { setOption: vi.fn(), resize: vi.fn(), dispose: vi.fn() }
const init = vi.fn(() => chart)
vi.mock('echarts/core', () => ({ init, use: vi.fn() }))

const { Chart } = await import('./Chart')

describe('Chart', () => {
  beforeEach(() => {
    init.mockClear()
    chart.setOption.mockClear()
  })

  it('gives screen readers the summary and passes the option to ECharts', () => {
    const option = { series: [{ type: 'line', data: [1, 2, 3] }] }
    render(<Chart option={option} summary="Fitness rose from 60 to 92." />)
    expect(screen.getByRole('img', { name: 'Fitness rose from 60 to 92.' })).toBeInTheDocument()
    expect(init).toHaveBeenCalledOnce()
    const [, theme, opts] = init.mock.calls[0] as unknown as [unknown, Record<string, unknown>, Record<string, unknown>]
    expect(opts).toEqual({ renderer: 'svg' })
    expect(theme).toHaveProperty('color')
    expect(chart.setOption).toHaveBeenCalledWith(expect.objectContaining(option), { notMerge: true })
  })

  it('cleans up the chart when removed', () => {
    const { unmount } = render(<Chart option={{}} summary="Empty chart." />)
    unmount()
    expect(chart.dispose).toHaveBeenCalled()
  })
})
