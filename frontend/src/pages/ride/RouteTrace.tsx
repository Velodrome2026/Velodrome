import { useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import type { RidePoint } from '../../api'
import { formatNumber } from '../../lib/format'
import styles from './RouteTrace.module.css'

type Props = {
  points: RidePoint[]
  /** Minute shown on the charts; its position is marked on the route. */
  activeIndex: number | null
  /** Pointing at the route picks the nearest minute (null when the pointer leaves). */
  onHover: (index: number | null) => void
}

const WIDTH = 1000
const PAD = 24

/**
 * The ride's GPS track as a plain line, scaled to fit. No map tiles: no outside service, no
 * addresses. Breaks where GPS was missing. Start and finish are where the visible track begins
 * and ends (the first and last km are hidden by the API).
 */
export function RouteTrace({ points, activeIndex, onHover }: Props) {
  const svgRef = useRef<SVGSVGElement>(null)
  // viewBox units per screen pixel, so markers and labels keep one on-screen size at any width.
  const [unit, setUnit] = useState(1)
  useEffect(() => {
    const svg = svgRef.current
    if (!svg || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => setUnit(svg.clientWidth ? WIDTH / svg.clientWidth : 1))
    observer.observe(svg)
    return () => observer.disconnect()
  }, [])

  const shape = useMemo(() => {
    const located = points.flatMap((p, index) => (p.lat !== null && p.lon !== null ? [{ index, lat: p.lat, lon: p.lon }] : []))
    if (located.length < 2) return null
    // Equirectangular projection, corrected for latitude so the shape isn't stretched.
    const midLat = (Math.min(...located.map((p) => p.lat)) + Math.max(...located.map((p) => p.lat))) / 2
    const k = Math.cos((midLat * Math.PI) / 180)
    const xs = located.map((p) => p.lon * k)
    const ys = located.map((p) => -p.lat)
    const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    const spanX = maxX - minX || 1e-6
    const spanY = maxY - minY || 1e-6
    const height = Math.min(Math.max((WIDTH * spanY) / spanX, 360), 900)
    const scale = Math.min((WIDTH - 2 * PAD) / spanX, (height - 2 * PAD) / spanY)
    const offX = (WIDTH - spanX * scale) / 2
    const offY = (height - spanY * scale) / 2
    const xy = new Map<number, [number, number]>()
    located.forEach((p, i) => xy.set(p.index, [offX + (xs[i] - minX) * scale, offY + (ys[i] - minY) * scale]))

    // One path, with a new segment wherever GPS was missing.
    let d = ''
    let previous = -2
    for (const p of located) {
      const [x, y] = xy.get(p.index)!
      d += `${p.index === previous + 1 ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`
      previous = p.index
    }
    return { d, height, xy, first: located[0].index, last: located[located.length - 1].index }
  }, [points])

  if (!shape) {
    return <p className={styles.none}>No GPS for this ride: an indoor ride, or GPS was off.</p>
  }

  function nearest(event: PointerEvent<SVGSVGElement>) {
    const svg = svgRef.current
    const matrix = svg?.getScreenCTM()
    if (!svg || !matrix || !shape) return
    const pt = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    let best: number | null = null
    let bestDist = Infinity
    for (const [index, [x, y]] of shape.xy) {
      const dist = (x - pt.x) ** 2 + (y - pt.y) ** 2
      if (dist < bestDist) {
        bestDist = dist
        best = index
      }
    }
    onHover(best)
  }

  const active = activeIndex !== null ? shape.xy.get(activeIndex) : undefined
  const [sx, sy] = shape.xy.get(shape.first)!
  const [fx, fy] = shape.xy.get(shape.last)!
  const km = points[points.length - 1]?.distance_km
  // Loops start and end in the same place: one marker then, not two labels on top of each other.
  const together = Math.hypot(sx - fx, sy - fy) < 28 * unit
  const font = 13 * unit
  const label = (x: number, y: number, text: string) => {
    const right = x > WIDTH * 0.72
    return (
      <text x={right ? x - 12 * unit : x + 12 * unit} y={y + font * 0.35} textAnchor={right ? 'end' : 'start'} fontSize={font}>
        {text}
      </text>
    )
  }

  return (
    <svg
      ref={svgRef}
      className={styles.trace}
      viewBox={`0 0 ${WIDTH} ${shape.height}`}
      role="img"
      aria-label={`Route outline${km ? ` of a ${formatNumber(km, 0)} km ride` : ''}, without map. Point at it to see that minute on the charts.`}
      onPointerMove={nearest}
      onPointerLeave={() => onHover(null)}
    >
      <path className={styles.path} d={shape.d} />
      {!together && (
        <g className={styles.finish}>
          <rect x={fx - 5 * unit} y={fy - 5 * unit} width={10 * unit} height={10 * unit} rx={2 * unit} />
          {label(fx, fy, 'Finish')}
        </g>
      )}
      <g className={styles.start}>
        <circle cx={sx} cy={sy} r={6 * unit} />
        {label(sx, sy, together ? 'Start and finish' : 'Start')}
      </g>
      {active && <circle className={styles.active} cx={active[0]} cy={active[1]} r={7 * unit} />}
    </svg>
  )
}
