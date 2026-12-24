import { act, renderHook, waitFor } from '@testing-library/react'
import { expect, test } from 'vitest'
import { fakeApi } from '../test/fakeApi'
import { usePins } from './usePins'

async function load(stored: number[]) {
  const api = fakeApi(stored)
  const { result } = renderHook(usePins)
  await waitFor(() => expect(result.current.pinned).toEqual(stored))
  const saves = () =>
    api.fetch.mock.calls.flatMap(([path, options]) => (options?.method ? [`${options.method} ${path}`] : []))
  return { api, pins: () => result.current, saves }
}

test('pinning and unpinning change only that rider, and are saved', async () => {
  const { api, pins, saves } = await load([1, 2])
  await act(async () => pins().togglePin(3))
  await act(async () => pins().togglePin(1))
  expect(pins().pinned).toEqual([2, 3])
  expect(api.storedPins()).toEqual([2, 3])
  expect(saves()).toEqual(['PUT /api/pins/3', 'DELETE /api/pins/1'])
})

test('a change shows before the server answers, and a second click meanwhile does nothing', async () => {
  const { api, pins, saves } = await load([])
  let answer: (response: Response) => void = () => {}
  api.fetch.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
  await act(async () => pins().togglePin(3))
  expect(pins().pinned).toEqual([3])
  await act(async () => pins().togglePin(3))
  expect([pins().pinned, saves()]).toEqual([[3], ['PUT /api/pins/3']])
  await act(async () => answer(new Response(null, { status: 204 })))
  await act(async () => pins().togglePin(3))
  expect([pins().pinned, saves()]).toEqual([[], ['PUT /api/pins/3', 'DELETE /api/pins/3']])
})

test.each([
  { was: 'pinned', stored: [1, 2] },
  { was: 'not pinned', stored: [2] },
])('a rider who was $was goes back when saving fails, and other changes stay', async ({ stored }) => {
  const { api, pins } = await load(stored)
  api.failPins('The database is not available.')
  await act(async () => {
    pins().togglePin(1)
    pins().togglePin(5)
  })
  expect(pins().pinned?.toSorted()).toEqual([...stored, 5])
  expect(pins().saveErrors).toEqual([
    { riderId: 1, wasPinned: stored.includes(1), message: 'The database is not available.' },
  ])
  await act(async () => pins().togglePin(5))
  expect(pins().saveErrors).toHaveLength(1)
  await act(async () => pins().togglePin(1))
  expect(pins().saveErrors).toEqual([])
  expect(pins().pinned?.includes(1)).toBe(!stored.includes(1))
})

test('when loading fails nothing can be pinned, until a retry works', async () => {
  const api = fakeApi([7])
  api.failPins('Not signed in.')
  const { result } = renderHook(usePins)
  await waitFor(() => expect(result.current.loadError).toBe('Not signed in.'))
  await act(async () => result.current.togglePin(1))
  expect([result.current.pinned, api.storedPins()]).toEqual([null, [7]])
  await act(async () => result.current.retryLoad())
  expect([result.current.pinned, result.current.loadError]).toEqual([[7], null])
})
