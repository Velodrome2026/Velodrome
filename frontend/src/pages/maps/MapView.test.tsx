import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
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

test('a background that does not load is explained, and the markers stay', () => {
  show([place('Ada')])
  fireEvent.error(images()[0])
  expect(screen.getByRole('status')).toHaveTextContent('The background map could not be loaded.')
  expect(screen.getByText('Ada · now')).toBeInTheDocument()
})
