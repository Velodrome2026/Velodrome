import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useEffect, useRef, useState } from 'react'
import type { Position } from '../../api'
import type { ChartRider } from '../../riders/riders'
import { riderColor, SHAPE_PATHS } from '../../riders/shapes'
import styles from './MapView.module.css'

/** Where a rider is: one marker with the rider's name and `detail`. */
type Place = { kind: 'place'; id: number; rider: ChartRider; detail: string; points: [Position] }
/** Where a rider rode: a line with a start and an end marker. At least one point. */
type Track = { kind: 'track'; id: number; rider: ChartRider; detail: string; points: Position[] }
export type MapItem = Place | Track

type Props = {
  /** What the map shows, for screen readers. */
  label: string
  /** Memoised: a new list redraws them all and shows them all. */
  items: MapItem[]
  /** Moves the map to one of the items, and puts it above the others. A new object moves it again. */
  target: { item: MapItem } | null
}

// OpenStreetMap needs no key. It asks for a credit on the map, and to be told which site its images are for:
// velodrome.conf hides that from other sites, so the images have their own referrer policy.
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const CREDIT =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'

const EUROPE: L.LatLngTuple = [46, 12]
const EUROPE_ZOOM = 4
const FIT_PADDING: L.PointTuple = [110, 50] // room for half a marker's label on each side
const CLOSEST_FIT = 13 // one marker alone would otherwise zoom in to a single house

/** A map that fills its parent. */
export function MapView({ label, items, target }: Props) {
  const element = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const drawn = useRef(new Map<MapItem, L.Layer[]>())
  const [view, setView] = useState({ latitude: EUROPE[0], longitude: EUROPE[1], zoom: EUROPE_ZOOM })
  const [hasBackground, setHasBackground] = useState(true)

  useEffect(() => {
    // Without the zoom animation: while it runs Leaflet ignores other moves, and it fails when the map is removed.
    const map = L.map(element.current!, { center: EUROPE, zoom: EUROPE_ZOOM, zoomAnimation: false })
    mapRef.current = map
    map.attributionControl.setPrefix(false)
    let hasImage = false
    L.tileLayer(TILES, { attribution: CREDIT, maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin' })
      .on('loading', () => (hasImage = false))
      .on('tileload', () => (hasImage = true))
      .on('load', () => setHasBackground(hasImage)) // all have loaded or failed
      .addTo(map)
    map.on('moveend', () => {
      const { lat, lng } = map.getCenter().wrap()
      setView({ latitude: lat, longitude: lng, zoom: map.getZoom() })
    })
    const observer = new ResizeObserver(() => map.invalidateSize())
    observer.observe(element.current!)
    return () => {
      observer.disconnect()
      map.remove()
    }
  }, [])

  useEffect(() => {
    drawn.current = new Map(items.map((item) => [item, draw(item)]))
    const layer = L.featureGroup([...drawn.current.values()].flat()).addTo(mapRef.current!)
    show(mapRef.current!, items.flatMap((item) => item.points))
    return () => void layer.remove()
  }, [items])

  useEffect(() => {
    if (!target) return
    show(mapRef.current!, target.item.points)
    drawn.current.get(target.item)?.forEach(raise)
  }, [target])

  return (
    <div className={styles.frame}>
      <div ref={element} className={styles.map} role="region" aria-label={label} />
      {!hasBackground && (
        <p className={styles.notice} role="status">
          The background map could not be loaded.
        </p>
      )}
      <p className={styles.position}>
        Longitude: {view.longitude.toFixed(4)} | Latitude: {view.latitude.toFixed(4)} | Zoom: {view.zoom}
      </p>
    </div>
  )
}

function show(map: L.Map, points: Position[]) {
  if (points.length > 0) map.fitBounds(L.latLngBounds(points.map(latLng)), { padding: FIT_PADDING, maxZoom: CLOSEST_FIT })
}

/** Riders at one place, or on one road, cover each other. */
function raise(layer: L.Layer) {
  if (layer instanceof L.Path) layer.bringToFront()
  layer.getTooltip()?.bringToFront()
}

const latLng = ({ latitude, longitude }: Position): L.LatLngTuple => [latitude, longitude]

// --- Drawing. Everything on the map is also in the list beside it, so the markers take no keyboard focus.

function draw(item: MapItem): L.Layer[] {
  const text = `${item.rider.name} · ${item.detail}`
  if (item.kind === 'place') {
    return [
      marker(item.points[0], pin(item.rider), [9, 9]).bindTooltip(textNode(text), {
        permanent: true,
        direction: 'top',
        offset: [0, -10],
      }).on('mouseover', (e) => raise(e.target)),
    ]
  }
  const line = item.points.map(latLng)
  return [
    // The white edge keeps the line visible on roads and woods of the same colour.
    L.polyline(line, { className: styles.lineEdge, interactive: false }),
    L.polyline(line, { className: styles.line, color: riderColor(item.rider.color) }).bindTooltip(textNode(text), {
      sticky: true,
    }),
    // On either side of their point, because most rides end where they started.
    marker(item.points[0], badge(item.rider, 'Start'), [60, 10]).bindTooltip(textNode(text)),
    marker(item.points[item.points.length - 1], badge(item.rider, 'End'), [0, 10]).bindTooltip(textNode(text)),
  ]
}

function marker(position: Position, html: HTMLElement, iconAnchor: L.PointTuple) {
  const icon = L.divIcon({ html, className: styles.marker, iconSize: undefined, iconAnchor })
  return L.marker(latLng(position), { icon, keyboard: false, riseOnHover: true })
}

/** The rider's colour and shape, because colours repeat after eight riders. */
const mark = ({ color, shape }: ChartRider) =>
  `<svg viewBox="0 0 12 12" aria-hidden="true"><path d="${SHAPE_PATHS[shape]}" fill="${riderColor(color)}"/></svg>`

function pin(rider: ChartRider): HTMLElement {
  const element = document.createElement('span')
  element.className = styles.pin
  element.innerHTML = mark(rider)
  return element
}

function badge(rider: ChartRider, text: 'Start' | 'End'): HTMLElement {
  const element = textNode(text)
  element.className = styles.badge
  element.dataset.end = text
  element.style.borderColor = riderColor(rider.color)
  element.insertAdjacentHTML('afterbegin', mark(rider))
  return element
}

/** Leaflet reads a string as HTML. Names come from the database, so they go in as text. */
function textNode(text: string): HTMLElement {
  const element = document.createElement('span')
  element.textContent = text
  return element
}
