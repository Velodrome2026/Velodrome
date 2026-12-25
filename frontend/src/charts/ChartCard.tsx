import { useEffect, useId, useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import type { DateRange } from '../api'
import { Button } from '../components/Button'
import { IconButton } from '../components/IconButton'
import { ChartIcon, ConfigureIcon, ExitFullScreenIcon, FullScreenIcon } from '../components/icons'
import { Popover } from '../components/Popover'
import { Select } from '../components/Select'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import { RiderMark } from '../riders/RiderMark'
import type { ChartRider } from '../riders/riders'
import styles from './ChartCard.module.css'
import { hasData, isLoaded, isTimeData, legendNote, type ChartData } from './chartData'
import { DataTableDialog } from './DataTableDialog'
import { EChart, type EChartHandle } from './EChart'
import { downloadChart, printChart, type ShownChart } from './export/exportChart'
import { buildTable } from './export/table'
import { ExportMenu } from './ExportMenu'
import { buildOption, type ChartSettings, type GroupBy } from './options'

/** A choice in the card's settings that changes which data is loaded: W or W/kg, granularity, one rider. */
export type ChartSetting = {
  label: string
  value: string
  choices: { value: string; label: string }[]
  onChange: (value: string) => void
}

type Props = {
  title: string
  /** What the values are, e.g. "Daily climb - m". */
  subtitle: string
  /** The dates that were asked for. Exported files name them. */
  dates: DateRange
  /** The chart's type, also while its data loads: it decides which settings there are. */
  kind: ChartData['kind']
  /** From useChartRiders(). */
  riders: ChartRider[]
  /**
   * null: nothing to show yet. When only the riders change, keep passing the last answer until the new one arrives:
   * the chart and its zoom stay, and a new rider is marked as loading.
   */
  data: ChartData | null
  error?: string | null
  onRetry?: () => void
  settings?: ChartSetting[]
  /** Shown under the legend, only when there is data: a table of the same values. */
  children?: ReactNode
}

const KIND_NAMES = { line: 'Line chart', scatter: 'Scatter chart', bars: 'Bar chart', radar: 'Radar chart' }

/** One chart with its title, settings, legend and full-screen view. Every chart in the app is one of these. */
export function ChartCard({ title, subtitle, dates, kind, riders, data, error, onRetry, settings = [], children }: Props) {
  const titleId = useId()
  const card = useRef<HTMLElement>(null)
  const isFullScreen = useIsFullScreen(card)
  const [hidden, setHidden] = useState<number[]>([])
  const [showAverage, setShowAverage] = useState(false)
  const [groupBy, setGroupBy] = useState<GroupBy>('metrics')
  const drawing = useRef<EChartHandle>(null)
  const [isTableOpen, setTableOpen] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)

  const isTime = kind === 'line' || kind === 'scatter'
  const isLoading = data === null || !riders.some((r) => isLoaded(data, r.riderId))
  const isEmpty = !isLoading && !riders.some((r) => hasData(data, r.riderId))

  // A rider who leaves the selection and comes back is shown again.
  if (hidden.some((id) => !riders.some((r) => r.riderId === id))) {
    setHidden(hidden.filter((id) => riders.some((r) => r.riderId === id)))
  }

  function toggleRider(riderId: number) {
    setHidden((ids) => (ids.includes(riderId) ? ids.filter((id) => id !== riderId) : [...ids, riderId]))
  }

  const heading = { title, subtitle, dates }
  const shown = data ? riders.filter((r) => !hidden.includes(r.riderId) && isLoaded(data, r.riderId)) : []
  const canExport = !error && !isLoading && !isEmpty && shown.length > 0

  /** Runs an export on what the card shows now. */
  async function runExport(name: string, run: (chart: ShownChart) => void | Promise<void>) {
    setExportError(null)
    try {
      await run({ heading, data: data!, riders: shown, settings: { showAverage, groupBy }, zoom: drawing.current?.zoom() ?? [] })
    } catch {
      setExportError(`${name} failed. Please try again.`)
    }
  }

  function toggleFullScreen() {
    const change = isFullScreen ? document.exitFullscreen() : card.current!.requestFullscreen()
    change.catch(() => {}) // the browser refused: the card stays as it is
  }

  return (
    <section ref={card} className={styles.card} data-kind={kind} aria-labelledby={titleId}>
      <div className={styles.top}>
        <div className={styles.titles}>
          <h2 id={titleId} className={styles.title}>
            {title}
          </h2>
          <p className={styles.subtitle}>{subtitle}</p>
        </div>
        {(isTime || kind === 'bars' || settings.length > 0) && (
          <Popover
            label={`${title} settings`}
            button={(props) => (
              <Button icon={<ConfigureIcon />} {...props}>
                Settings
              </Button>
            )}
          >
            <div className={styles.settings}>
              {isTime && (
                <label className={styles.switch}>
                  Average line per rider
                  <input
                    type="checkbox"
                    role="switch"
                    checked={showAverage}
                    onChange={(e) => setShowAverage(e.target.checked)}
                  />
                </label>
              )}
              {kind === 'bars' && (
                <Select label="Group by" value={groupBy} onChange={(e) => setGroupBy(e.target.value as GroupBy)}>
                  <option value="metrics">Metrics</option>
                  <option value="riders">Cyclists</option>
                </Select>
              )}
              {settings.map(({ label, value, choices, onChange }) => (
                <Select key={label} label={label} value={value} onChange={(e) => onChange(e.target.value)}>
                  {choices.map((choice) => (
                    <option key={choice.value} value={choice.value}>
                      {choice.label}
                    </option>
                  ))}
                </Select>
              ))}
            </div>
          </Popover>
        )}
        {canExport && (
          <ExportMenu
            onViewTable={() => setTableOpen(true)}
            onPrint={() => runExport('Printing', printChart)}
            onDownload={(format) => runExport('The download', (chart) => downloadChart(chart, format))}
          />
        )}
        <IconButton label={isFullScreen ? 'Exit full screen' : 'Full screen'} onClick={toggleFullScreen}>
          {isFullScreen ? <ExitFullScreenIcon /> : <FullScreenIcon />}
        </IconButton>
      </div>

      {exportError && (
        <p className={styles.exportError} role="alert">
          {exportError}
        </p>
      )}
      {isTableOpen && canExport && (
        <DataTableDialog heading={heading} table={buildTable(data!, shown)} onClose={() => setTableOpen(false)} />
      )}

      <div className={styles.content}>
        {error ? (
          <ErrorState onRetry={onRetry}>{error}</ErrorState>
        ) : isLoading ? (
          <LoadingState />
        ) : isEmpty ? (
          <EmptyState title="No data" icon={<ChartIcon />}>
            The selected riders have no values for these dates
          </EmptyState>
        ) : (
          <>
            <Plot
              ref={drawing}
              title={title}
              data={data}
              riders={riders}
              hidden={hidden}
              showAverage={showAverage}
              groupBy={groupBy}
            />
            <ul className={styles.legend} aria-label="Riders">
              {riders.map((rider) => (
                <li key={rider.riderId}>
                  <button
                    type="button"
                    className={styles.rider}
                    aria-pressed={!hidden.includes(rider.riderId)}
                    title={hidden.includes(rider.riderId) ? 'Show in this chart' : 'Hide from this chart'}
                    onClick={() => toggleRider(rider.riderId)}
                  >
                    <RiderMark color={rider.color} shape={rider.shape} />
                    <span className={styles.riderName}>{rider.name}</span>
                    <span className={styles.note}>{legendNote(data, rider.riderId, showAverage)}</span>
                  </button>
                </li>
              ))}
            </ul>
            {data.kind === 'radar' && data.levels && (
              <ul className={styles.levels} aria-label="Benchmark percentiles">
                {data.levels.map(({ name }, i) => (
                  <li key={name}>
                    <span className={styles.swatch} style={{ background: `var(--benchmark-${i + 1})` }} />
                    {name}
                  </li>
                ))}
              </ul>
            )}
            {children}
          </>
        )}
      </div>
    </section>
  )
}

type PlotProps = ChartSettings & { ref: Ref<EChartHandle>; title: string; data: ChartData; riders: ChartRider[]; hidden: number[] }

function Plot({ ref, title, data, riders, hidden, showAverage, groupBy }: PlotProps) {
  const option = useMemo(() => {
    const shown = riders.filter((r) => !hidden.includes(r.riderId) && isLoaded(data, r.riderId))
    return buildOption(data, shown, { showAverage, groupBy })
  }, [data, riders, hidden, showAverage, groupBy])
  const { periods } = data.summary
  return (
    <EChart
      ref={ref}
      option={option}
      label={`${title}. ${KIND_NAMES[data.kind]} of ${riders.map((r) => r.name).join(', ')}.`}
      // Other dates or periods: the old zoom means nothing there.
      zoomKey={isTimeData(data) ? `${data.granularity} ${periods[0]} ${periods.length} ${data.metric.unit}` : null}
    />
  )
}

/** Escape also leaves full screen, so the browser is asked, not remembered. */
function useIsFullScreen(element: React.RefObject<HTMLElement | null>): boolean {
  const [isFullScreen, setFullScreen] = useState(false)
  useEffect(() => {
    const update = () => setFullScreen(document.fullscreenElement !== null && document.fullscreenElement === element.current)
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [element])
  return isFullScreen
}
