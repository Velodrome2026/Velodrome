import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { Button } from './Button'
import { EmptyState, ErrorState, LoadingState } from './States'

test('loading is announced', () => {
  render(<LoadingState />)
  expect(screen.getByRole('status')).toHaveTextContent('Loading data...')
})

test('an error says what failed and can be retried', async () => {
  const retry = vi.fn()
  render(<ErrorState onRetry={retry}>Database unavailable</ErrorState>)
  expect(screen.getByRole('alert')).toHaveTextContent('Database unavailable')
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(retry).toHaveBeenCalledOnce()
})

test('an empty state can offer an action', async () => {
  const reset = vi.fn()
  render(
    <EmptyState
      title="No riders were found for the selected filtering."
      action={<Button onClick={reset}>Reset filter</Button>}
    />,
  )
  await userEvent.click(screen.getByRole('button', { name: 'Reset filter' }))
  expect(reset).toHaveBeenCalledOnce()
})
