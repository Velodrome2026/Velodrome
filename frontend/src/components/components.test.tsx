import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { Button } from './Button'
import { SegmentedControl, Select } from './Select'
import { Stat, StatStrip } from './Stat'
import { DataState } from './States'

describe('Stat', () => {
  it('shows the value, unit and a change that says its direction in words', () => {
    render(
      <StatStrip label="Key numbers">
        <Stat label="Fitness" value={92} delta={{ value: 4, period: 'in 7 days', better: 'up' }} />
      </StatStrip>,
    )
    expect(screen.getByText('92')).toBeInTheDocument()
    const delta = screen.getByText('in 7 days').closest('dd')!
    expect(delta).toHaveTextContent('Up +4 in 7 days')
    expect(delta).toHaveAttribute('data-tone', 'good')
  })

  it('marks a change in the wrong direction as bad and uses a real minus sign', () => {
    render(
      <StatStrip label="Key numbers">
        <Stat label="Fitness" value={88} delta={{ value: -6, period: 'in 7 days', better: 'up' }} />
      </StatStrip>,
    )
    const delta = screen.getByText('in 7 days').closest('dd')!
    expect(delta).toHaveAttribute('data-tone', 'bad')
    expect(delta).toHaveTextContent('−6')
  })

  it('says "No data" instead of showing a number that does not exist', () => {
    render(
      <StatStrip label="Key numbers">
        <Stat label="Heart rate" value={null} unit="bpm" delta={{ value: 3, period: 'in 7 days', better: 'up' }} />
      </StatStrip>,
    )
    expect(screen.getByText('No data')).toBeInTheDocument()
    expect(screen.queryByText('in 7 days')).not.toBeInTheDocument()
  })
})

describe('DataState', () => {
  it('shows loading, empty and error in place of the content', async () => {
    const retry = vi.fn()
    const user = userEvent.setup()
    const { rerender } = render(<DataState status="loading">content</DataState>)
    expect(screen.getByRole('status')).toHaveTextContent('Loading')
    expect(screen.queryByText('content')).not.toBeInTheDocument()

    rerender(<DataState status="empty" emptyText="No rides in 2019.">content</DataState>)
    expect(screen.getByText('No rides in 2019.')).toBeInTheDocument()

    rerender(
      <DataState status="error" errorText="The database didn't answer." onRetry={retry}>
        content
      </DataState>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent("The database didn't answer.")
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(retry).toHaveBeenCalledOnce()

    rerender(<DataState status="ready">content</DataState>)
    expect(screen.getByText('content')).toBeInTheDocument()
  })
})

describe('Button', () => {
  it('blocks clicks while loading and keeps its label', async () => {
    const click = vi.fn()
    const user = userEvent.setup()
    render(
      <Button loading onClick={click}>
        Saving
      </Button>,
    )
    const button = screen.getByRole('button', { name: 'Saving' })
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')
    await user.click(button)
    expect(click).not.toHaveBeenCalled()
  })
})

describe('Select and SegmentedControl', () => {
  it('select reports the chosen value', async () => {
    const change = vi.fn()
    const user = userEvent.setup()
    const options = [
      { value: '2024', label: '2024' },
      { value: '2023', label: '2023' },
    ]
    render(<Select label="Season" options={options} value="2024" onChange={change} />)
    await user.selectOptions(screen.getByLabelText('Season'), '2023')
    expect(change).toHaveBeenCalledWith('2023')
  })

  it('segmented control is a labelled radio group', async () => {
    const change = vi.fn()
    const user = userEvent.setup()
    const options = [
      { value: 'wkg', label: 'W/kg' },
      { value: 'w', label: 'Watts' },
    ]
    render(<SegmentedControl label="Power unit" options={options} value="wkg" onChange={change} />)
    expect(screen.getByRole('group', { name: 'Power unit' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'W/kg' })).toBeChecked()
    await user.click(screen.getByRole('radio', { name: 'Watts' }))
    expect(change).toHaveBeenCalledWith('w')
  })
})

describe('DateField', () => {
  it('is a labelled date input with its limits, and reports a whole day once typing pauses', async () => {
    const { act, fireEvent } = await import('@testing-library/react')
    const { DateField } = await import('./DateField')
    vi.useFakeTimers()
    try {
      const change = vi.fn()
      render(<DateField label="From" value="2023-03-01" min="2023-01-01" max="2023-12-31" onChange={change} />)
      const input = screen.getByLabelText('From')
      expect(input).toHaveAttribute('type', 'date')
      expect(input).toHaveValue('2023-03-01')
      expect(input).toHaveAttribute('min', '2023-01-01')
      expect(input).toHaveAttribute('max', '2023-12-31')
      // Arrow keys or typing: several changes, one report after the pause, with the last day.
      fireEvent.change(input, { target: { value: '2023-03-02' } })
      fireEvent.change(input, { target: { value: '2023-03-03' } })
      expect(change).not.toHaveBeenCalled()
      act(() => vi.advanceTimersByTime(600))
      expect(change).toHaveBeenCalledExactlyOnceWith('2023-03-03')
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps a half-typed or out-of-range date as a draft and never reports it', async () => {
    const { act, fireEvent } = await import('@testing-library/react')
    const { DateField } = await import('./DateField')
    vi.useFakeTimers()
    try {
      const change = vi.fn()
      render(<DateField label="From" value="2023-03-01" min="2023-01-01" max="2023-12-31" onChange={change} />)
      const input = screen.getByLabelText('From')
      fireEvent.change(input, { target: { value: '0002-03-01' } }) // Chrome, the first digit of the year
      expect(input).toHaveValue('0002-03-01') // stays in the field
      expect(input).toHaveAttribute('aria-invalid', 'true')
      fireEvent.change(input, { target: { value: '' } }) // a cleared segment
      expect(input).toHaveValue('')
      fireEvent.change(input, { target: { value: '2024-01-05' } }) // a whole day, but after max
      act(() => vi.advanceTimersByTime(1000))
      expect(change).not.toHaveBeenCalled()
      fireEvent.blur(input) // leaving it puts the last good day back
      expect(input).toHaveValue('2023-03-01')
      fireEvent.change(input, { target: { value: '2023-04-10' } })
      fireEvent.keyDown(input, { key: 'Enter' }) // Enter sends at once
      expect(change).toHaveBeenCalledExactlyOnceWith('2023-04-10')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('CoverageMeter', () => {
  it('shows the share as a number, "<1%" for tiny shares, "None" for zero and a dash without rides', async () => {
    const { CoverageMeter } = await import('./CoverageMeter')
    const { rerender } = render(<CoverageMeter value={0.84} label="rides with power" />)
    expect(screen.getByRole('meter', { name: 'rides with power' })).toHaveAttribute('aria-valuenow', '84')
    expect(screen.getByText('84%')).toBeInTheDocument()
    rerender(<CoverageMeter value={0.004} label="rides with power" />)
    expect(screen.getByText('<1%')).toBeInTheDocument()
    rerender(<CoverageMeter value={0} label="rides with power" />)
    expect(screen.getByText('None')).toBeInTheDocument()
    rerender(<CoverageMeter value={null} label="rides with power" />)
    expect(screen.queryByRole('meter')).not.toBeInTheDocument()
  })
})
