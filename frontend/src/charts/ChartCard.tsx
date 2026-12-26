import { useEffect, useId, useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import type { DateRange } from '../api'
import { Button } from '../components/Button'
import { IconButton } from '../components/IconButton'
import { ChartIcon, ConfigureIcon, ExitFullScreenIcon, FullScreenIcon } from '../components/icons'
import { Popover } from '../components/Popover'
import { Select } from '../components/Select'
import { Slider } from '../components/Slider'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import { RiderMark } from '../riders/RiderMark'
import styles from './ChartCard.module.css'
import { hasData, isLoaded, isTimeData, isTimeKind, legendNote, toggled, type ChartData, type ChartLine } from './chartData'
import { DataTableDialog } from './DataTableDialog'
import { EChart, type EChartHandle } from './EChart'
import { downloadChart, printChart, type ShownChart } from './export/exportChart'
import { buildTable } from './export/table'
import { ExportMenu } from './ExportMenu'
import { buildOption, type ChartSettings, type GroupBy } from './options'

/** A choice in the card's settings that changes what is shown: W or W/kg, granularity, one rider. */
type ChoiceSetting = {
  label: string
  value: string
  choices: { value: string; label: string }[]
  onChange: (value: string) => void
  percent?: undefined
}

/** A number from 0 to 100 in the card's settings. */
type PercentSetting = { label: string; percent: number; hint: string; onChange: (percent: number) => void }

export type ChartSetting = ChoiceSetting | PercentSetting

type Props = {
  title: string
  /** What the values are, e.g. "Daily climb - m". */
  subtitle: string
  /** The dates that were asked for. Exported files name them. */
  dates: DateRange
  /** The chart's type, also while its data loads: it decides which settings there are. */
  kind: ChartData['kind']
  /** From useChartRiders(), or the periods of one rider. */
  riders: ChartLine[]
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
  /** The ids that are off in the legend, when the caller decides. Without it the card starts with everything on. */
  hidden?: number[]
  /** A click on a name in the legend. Needed with `hidden`. */
  onToggle?: (id: number) => void
  /** For a chart whose lines aren't riders: what the legend lists, and what is drawn, for screen readers. */
  legendLabel?: string
  drawingOf?: string
  emptyText?: string
  /** What the user should know about the values. In the card, and in everything that is exported. */
  notes?: string[]
  /** The start of the exported files' names, instead of the title. */
  fileTitle?: string
  /** The numbers are made up: nothing can be downloaded, and there is no full screen. */
  isSample?: boolean
}

/** A long list of periods scrolls. The latest ones, which start on, are at its end. */
function scrollToEnd(list: HTMLElement | null) {
  if (list) list.scrollTop = list.scrollHeight
}

const KIND_NAMES: Record<ChartData['kind'], string> = {
  line: 'Line chart',
  scatter: 'Scatter chart',
  bars: 'Bar chart',
  timeBars: 'Bar chart',
  radar: 'Radar chart',
}

/** "Average line per rider", or per metric or period: one of what the legend lists. */
const averageLabel = (legendLabel: string) => `Average line per ${legendLabel.toLowerCase().replace(/s$/, '')}`

/** One chart with its title, settings, legend and full-screen view. Every chart in the app is one of these. */
export function ChartCard({
  title,
  subtitle,
  dates,
  kind,
  riders,
  data,
  error,
  onRetry,
  settings = [],
  children,
  hidden: givenHidden,
  onToggle,
  legendLabel = 'Riders',
  drawingOf = riders.map((r) => r.name).join(', '),
  emptyText = 'The selected riders have no values for these dates',
  notes,
  fileTitle,
  isSample = false,
}: Props) {
  const titleId = useId()
  const card = useRef<HTMLElement>(null)
  const isFullScreen = useIsFullScreen(card)
  const [ownHidden, setOwnHidden] = useState<number[]>([])
  const hidden = givenHidden ?? ownHidden
  const [showAverage, setShowAverage] = useState(false)
  const [groupBy, setGroupBy] = useState<GroupBy>('metrics')
  const drawing = useRef<EChartHandle>(null)
  const [isTableOpen, setTableOpen] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)

  const isTime = isTimeKind(kind)
  const isLoading = data === null || !riders.some((r) => isLoaded(data, r.riderId))
  const isEmpty = !isLoading && !riders.some((r) => hasData(data, r.riderId))

  // A rider who leaves the selection and comes back is shown again.
  if (ownHidden.some((id) => !riders.some((r) => r.riderId === id))) {
    setOwnHidden(ownHidden.filter((id) => riders.some((r) => r.riderId === id)))
  }

  function toggleRider(riderId: number) {
    if (onToggle) onToggle(riderId)
    else setOwnHidden((ids) => toggled(ids, riderId))
  }

  const heading = { title, subtitle, dates, notes, fileTitle }
  const shown = data ? riders.filter((r) => !hidden.includes(r.riderId) && isLoaded(data, r.riderId)) : []
  const canExport = !isSample && !error && !isLoading && !isEmpty && shown.length > 0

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
                  {averageLabel(legendLabel)}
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
              {settings.map((setting) =>
                setting.percent !== undefined ? (
                  <Slider
                    key={setting.label}
                    label={setting.label}
                    value={setting.percent}
                    hint={setting.hint}
                    onChange={setting.onChange}
                  />
                ) : (
                  <Select
                    key={setting.label}
                    label={setting.label}
                    value={setting.value}
                    onChange={(e) => setting.onChange(e.target.value)}
                  >
                    {setting.choices.map((choice) => (
                      <option key={choice.value} value={choice.value}>
                        {choice.label}
                      </option>
                    ))}
                  </Select>
                ),
              )}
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
        {!isSample && (
          <IconButton label={isFullScreen ? 'Exit full screen' : 'Full screen'} onClick={toggleFullScreen}>
            {isFullScreen ? <ExitFullScreenIcon /> : <FullScreenIcon />}
          </IconButton>
        )}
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
            {emptyText}
          </EmptyState>
        ) : (
          <>
            <Plot
              ref={drawing}
              label={`${title}. ${KIND_NAMES[data.kind]} of ${drawingOf}.`}
              data={data}
              riders={riders}
              hidden={hidden}
              showAverage={showAverage}
              groupBy={groupBy}
            />
            <ul
              ref={scrollToEnd}
              className={styles.legend}
              data-scrolls={riders[0].period !== undefined}
              aria-label={legendLabel}
            >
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
            {notes && notes.length > 0 && (
              <div className={styles.notes}>
                {notes.map((note) => (
                  <p key={note}>{note}</p>
                ))}
              </div>
            )}
            {children}
          </>
        )}
      </div>
    </section>
  )
}

type PlotProps = ChartSettings & { ref: Ref<EChartHandle>; label: string; data: ChartData; riders: ChartLine[]; hidden: number[] }

function Plot({ ref, label, data, riders, hidden, showAverage, groupBy }: PlotProps) {
  const option = useMemo(() => {
    const shown = riders.filter((r) => !hidden.includes(r.riderId) && isLoaded(data, r.riderId))
    return buildOption(data, shown, { showAverage, groupBy })
  }, [data, riders, hidden, showAverage, groupBy])
  const { periods } = data.summary
  return (
    <EChart
      ref={ref}
      option={option}
      label={label}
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
