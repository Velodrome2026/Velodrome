import { BarChart, LineChart, ScatterChart } from 'echarts/charts'
import { DataZoomInsideComponent, GridComponent, MarkLineComponent, PolarComponent, ToolboxComponent, TooltipComponent } from 'echarts/components'
import { init, use as register, type ECharts, type EChartsCoreOption } from 'echarts/core'
import { LabelLayout } from 'echarts/features'
import { SVGRenderer } from 'echarts/renderers'
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { Button } from '../components/Button'
import styles from './EChart.module.css'
import { isDates, zoomedOption } from './options'

// Only the parts we use, to keep the app small.
register([
  LineChart,
  BarChart,
  ScatterChart,
  GridComponent,
  PolarComponent,
  TooltipComponent,
  MarkLineComponent,
  ToolboxComponent,
  DataZoomInsideComponent,
  LabelLayout,
  SVGRenderer,
])

/** One axis of the zoomed box. After a reset it has `start` and `end` instead of values. */
export type ZoomRange = { dataZoomId: string; startValue?: number; endValue?: number }

/** What the chart is zoomed in on now. Empty: it shows everything. */
export type EChartHandle = { zoom: () => ZoomRange[] }

type Props = {
  ref?: Ref<EChartHandle>
  /** Memoised: a new object redraws the chart. */
  option: EChartsCoreOption
  /** What the chart shows, for screen readers. */
  label: string
  /** The zoomed dates stay while this stays the same. null: the chart can't be zoomed. */
  zoomKey: string | null
}

/** Draws an ECharts option and fills its parent. Dragging a box zooms in on it. */
export function EChart({ ref, option, label, zoomKey }: Props) {
  const frame = useRef<HTMLDivElement>(null)
  const element = useRef<HTMLDivElement>(null)
  const chartRef = useRef<ECharts | null>(null)
  const drawn = useRef(option)
  const zoom = useRef<{ key: string | null; ranges: ZoomRange[] }>({ key: null, ranges: [] })
  const [isZoomed, setZoomed] = useState(false)
  useImperativeHandle(ref, () => ({ zoom: () => zoom.current.ranges }), [])

  useEffect(() => {
    const chart = init(element.current, null, { renderer: 'svg' })
    chartRef.current = chart
    // From the event, because getOption() leaves out the zoom of the drag tool.
    chart.on('datazoom', (event) => {
      const { batch } = event as { batch: ZoomRange[] }
      zoom.current.ranges = mergeZoom(zoom.current.ranges, batch)
      setZoomed(zoom.current.ranges.length > 0)
      chart.setOption(zoomedOption(drawn.current, zoom.current.ranges))
    })
    const observer = new ResizeObserver(() => chart.resize())
    observer.observe(element.current!)
    return () => {
      observer.disconnect()
      chart.dispose()
    }
  }, [])

  useEffect(() => {
    const chart = chartRef.current!
    // ECharts replaces the drag tool but leaves the old one listening, and then one drag zooms twice.
    if (zoomKey !== null) switchDragTool(chart, false)
    chart.setOption(option, { notMerge: true })
    drawn.current = option
    // A new option starts without zoom and without the drag tool. Only the dates are zoomed again: with other riders
    // the old range of values may be empty.
    zoom.current = { key: zoomKey, ranges: zoom.current.key === zoomKey ? zoom.current.ranges.filter(isDates) : [] }
    setZoomed(zoom.current.ranges.length > 0)
    if (zoomKey === null) return
    const batch = zoom.current.ranges.map(({ dataZoomId, startValue, endValue }) => ({ dataZoomId, startValue, endValue }))
    if (batch.length > 0) chart.dispatchAction({ type: 'dataZoom', batch })
    switchDragTool(chart, true)
  }, [option, zoomKey])

  function resetZoom() {
    const batch = zoom.current.ranges.map(({ dataZoomId }) => ({ dataZoomId, start: 0, end: 100 }))
    // An open tooltip would move to another period: ECharts remembers its place among the drawn points.
    chartRef.current!.dispatchAction({ type: 'hideTip' })
    chartRef.current!.dispatchAction({ type: 'dataZoom', batch })
    frame.current!.focus() // the button disappears
  }

  return (
    <div ref={frame} className={styles.frame} tabIndex={-1}>
      <div ref={element} className={styles.canvas} role="img" aria-label={label} />
      {isZoomed && (
        <div className={styles.reset}>
          <Button onClick={resetZoom}>Reset zoom</Button>
        </div>
      )}
    </div>
  )
}

/**
 * A drag names only the axes of the row it was in, and the other row keeps its range of values. Both rows always show
 * the same dates, so new dates replace those of either row.
 */
const mergeZoom = (ranges: ZoomRange[], batch: ZoomRange[]) => [
  ...ranges.filter((old) => !batch.some((z) => z.dataZoomId === old.dataZoomId || (isDates(z) && isDates(old)))),
  ...batch.filter((z) => z.startValue !== undefined),
]

const switchDragTool = (chart: ECharts, isOn: boolean) =>
  chart.dispatchAction({ type: 'takeGlobalCursor', key: 'dataZoomSelect', dataZoomSelectActive: isOn })
