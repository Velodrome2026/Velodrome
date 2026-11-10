import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { DataTable } from './DataTable'
import { sortRows, type Column } from './table'

type Ride = { id: number; title: string; tss: number | null }

const rides: Ride[] = [
  { id: 1, title: 'Endurance', tss: 120 },
  { id: 2, title: 'Recovery', tss: null },
  { id: 3, title: 'Threshold', tss: 180 },
]

const columns: Column<Ride>[] = [
  { key: 'title', header: 'Ride', value: (r) => r.title },
  { key: 'tss', header: 'TSS', value: (r) => r.tss, numeric: true },
]

const titles = () => screen.getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell')[0].textContent)

describe('sortRows', () => {
  it('puts missing values last in both directions', () => {
    const tss = columns[1]
    expect(sortRows(rides, tss, 'asc').map((r) => r.id)).toEqual([1, 3, 2])
    expect(sortRows(rides, tss, 'desc').map((r) => r.id)).toEqual([3, 1, 2])
  })
})

describe('DataTable', () => {
  it('sorts by a column on click, numbers biggest first, and reverses on a second click', async () => {
    const user = userEvent.setup()
    render(<DataTable caption="Rides" columns={columns} rows={rides} getRowKey={(r) => r.id} />)
    expect(titles()).toEqual(['Endurance', 'Recovery', 'Threshold'])

    await user.click(screen.getByRole('button', { name: 'TSS' }))
    expect(titles()).toEqual(['Threshold', 'Endurance', 'Recovery'])
    expect(screen.getByRole('columnheader', { name: 'TSS' })).toHaveAttribute('aria-sort', 'descending')

    await user.click(screen.getByRole('button', { name: 'TSS' }))
    expect(titles()).toEqual(['Endurance', 'Threshold', 'Recovery'])
    expect(screen.getByRole('columnheader', { name: 'TSS' })).toHaveAttribute('aria-sort', 'ascending')
  })

  it('sorts text A to Z first', async () => {
    const user = userEvent.setup()
    render(<DataTable caption="Rides" columns={columns} rows={[...rides].reverse()} getRowKey={(r) => r.id} />)
    await user.click(screen.getByRole('button', { name: 'Ride' }))
    expect(titles()).toEqual(['Endurance', 'Recovery', 'Threshold'])
  })

  it('shows a dash for missing values and a message when empty', () => {
    const { rerender } = render(<DataTable caption="Rides" columns={columns} rows={rides} getRowKey={(r) => r.id} />)
    expect(screen.getAllByRole('row')[2]).toHaveTextContent('–')
    rerender(<DataTable caption="Rides" columns={columns} rows={[]} getRowKey={(r) => r.id} empty="No rides this season." />)
    expect(screen.getByText('No rides this season.')).toBeInTheDocument()
  })

  it('has a caption for screen readers', () => {
    render(<DataTable caption="Recent rides" columns={columns} rows={rides} getRowKey={(r) => r.id} />)
    expect(screen.getByRole('table', { name: 'Recent rides' })).toBeInTheDocument()
  })
})
