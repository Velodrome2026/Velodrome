import { useEffect, useRef } from 'react'
import * as echarts from 'echarts/core'
import { BarChart, HeatmapChart, LineChart, RadarChart, ScatterChart } from 'echarts/charts'
import {
  DataZoomComponent,
  GridComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  RadarComponent,
  TooltipComponent,
  VisualMapContinuousComponent,
} from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'
import { buildTheme, readTokens, useColorScheme } from './theme'
import styles from './Chart.module.css'

// Only the chart types and parts we use, to keep the app small.
echarts.use([
  LineChart,
  BarChart,
  RadarChart,
  ScatterChart,
  HeatmapChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  MarkLineComponent,
  MarkAreaComponent,
  DataZoomComponent,
  RadarComponent,
  VisualMapContinuousComponent,
  SVGRenderer,
])

export type ChartOption = echarts.EChartsCoreOption

export type ChartEvents = Record<string, (params: unknown) => void>

type Props = {
  option: ChartOption
  /** One or two sentences a screen reader reads instead of the chart. */
  summary: string
  height?: number
  /** ECharts events to listen to, e.g. { updateAxisPointer: (p) => … }. */
  events?: ChartEvents
  /** Gives the page the chart instance (e.g. to show a tooltip from elsewhere); null when it goes. */
  onReady?: (chart: echarts.ECharts | null) => void
}

/**
 * An ECharts chart that follows the design tokens (colours, font, light/dark) and resizes with
 * its container. Pass a memoised option: a new object redraws the chart.
 */
export function Chart({ option, summary, height = 280, events, onReady }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<echarts.ECharts | null>(null)
  const scheme = useColorScheme()
  // Latest handlers, so the chart doesn't need re-creating when they change.
  const eventsRef = useRef(events)
  const readyRef = useRef(onReady)
  useEffect(() => {
    eventsRef.current = events
    readyRef.current = onReady
  })

  // Create the chart, and recreate it when the colour scheme changes (the theme is fixed at init).
  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    const chart = echarts.init(element, buildTheme(readTokens()), { renderer: 'svg' })
    chartRef.current = chart
    for (const name of Object.keys(eventsRef.current ?? {})) {
      chart.on(name, (params: unknown) => eventsRef.current?.[name]?.(params))
    }
    readyRef.current?.(chart)
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => chart.resize())
    resize?.observe(element)
    return () => {
      resize?.disconnect()
      readyRef.current?.(null)
      chart.dispose()
      chartRef.current = null
    }
  }, [scheme])

  useEffect(() => {
    chartRef.current?.setOption({ aria: { enabled: false }, ...option }, { notMerge: true })
  }, [option, scheme])

  return (
    <div className={styles.frame}>
      <div ref={containerRef} className={styles.canvas} style={{ height }} role="img" aria-label={summary} />
    </div>
  )
}
