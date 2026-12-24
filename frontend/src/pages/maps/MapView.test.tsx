import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { SHAPE_PATHS } from '../../riders/shapes'
import { MapView, type MapItem } from './MapView'

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600)
  return () => vi.restoreAllMocks()
})

const ADA = { riderId: 1, color: 0, shape: 0, name: 'Ada' }
const place = (name: string): MapItem => ({
  kind: 'place',
  id: 1,
  rider: { ...ADA, name },
  detail: 'now',
  points: [{ latitude: 31, longitude: 34 }],
})
const show = (items: MapItem[]) => render(<MapView label="Map" items={items} target={null} />)
const images = () => [...document.querySelectorAll<HTMLImageElement>('img.leaflet-tile')]

test('the background comes from OpenStreetMap, with its credit, and says which site asks', () => {
  show([place('Ada')])
  expect(screen.getByRole('link', { name: 'OpenStreetMap' })).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright')
  expect(images().length).toBeGreaterThan(0)
  for (const image of images()) {
    expect(image.src).toMatch(/^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/)
    expect(image.referrerPolicy).toBe('strict-origin-when-cross-origin')
  }
})

test('a name is shown as text, never read as HTML', () => {
  show([place('<img src="x" class="injected">')])
  expect(screen.getByText('<img src="x" class="injected"> · now')).toBeInTheDocument()
  expect(document.querySelector('.injected')).toBeNull()
})

test('new items replace the old ones', () => {
  const { rerender } = show([place('Ada')])
  rerender(<MapView label="Map" items={[place('Ben')]} target={null} />)
  expect(screen.getByText('Ben · now')).toBeInTheDocument()
  expect(screen.queryByText('Ada · now')).not.toBeInTheDocument()
})

test('Quick Travel puts the label of its rider above the others at the same place', () => {
  const items = [place('Ada'), place('Ben'), place('Cleo')]
  const labels = () => screen.getAllByText(/ · now$/).map((label) => label.textContent)
  const { rerender } = show(items)
  expect(labels()).toEqual(['Ada · now', 'Ben · now', 'Cleo · now'])
  rerender(<MapView label="Map" items={items} target={{ item: items[0] }} />)
  expect(labels()).toEqual(['Ben · now', 'Cleo · now', 'Ada · now'])
})

test('the start and end of a route show the shape of the rider, because colours repeat', () => {
  const points = [{ latitude: 31, longitude: 34 }]
  show([1, 9].map((id) => ({ kind: 'track', id, rider: { ...ADA, shape: id === 1 ? 0 : 1 }, detail: '', points })))
  const shapes = screen.getAllByText('Start').map((badge) => badge.querySelector('path')!.getAttribute('d'))
  expect(shapes).toEqual([SHAPE_PATHS[0], SHAPE_PATHS[1]])
})

test('one image that fails does not hide that the others loaded', () => {
  show([place('Ada')])
  const [last, ...others] = images()
  for (const image of others) fireEvent.load(image)
  fireEvent.error(last)
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('a background that does not load is explained, and the markers stay', () => {
  show([place('Ada')])
  for (const image of images()) fireEvent.error(image)
  expect(screen.getByRole('status')).toHaveTextContent('The background map could not be loaded.')
  expect(screen.getByText('Ada · now')).toBeInTheDocument()
})
