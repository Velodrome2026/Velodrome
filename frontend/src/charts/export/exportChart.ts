import { isTimeData, type ChartData, type ChartLine } from '../chartData'
import type { ZoomRange } from '../EChart'
import type { ChartSettings } from '../options'
import { addDays } from '../../lib/dates'
import { toCsv } from './csv'
import { toPdf } from './pdf'
import { toPixels, toSvg } from './picture'
import { buildTable, type Heading } from './table'
import { toXlsx } from './xlsx'

export type Format = 'png' | 'jpeg' | 'svg' | 'pdf' | 'csv' | 'xlsx'

/** A chart as it is on the screen: `riders` are the ones shown, not those hidden in the legend. */
export type ShownChart = {
  heading: Heading
  data: ChartData
  riders: ChartLine[]
  settings: ChartSettings
  zoom: ZoomRange[]
}

/*
 * Every file is made here, in the browser. Nothing in this folder may send a request: the old site sent the riders'
 * data to another company's server for its downloads.
 */

/** Pictures show the zoomed dates. Files with numbers have all the chart's dates. */
export async function downloadChart(chart: ShownChart, format: Format): Promise<void> {
  const { heading, blob } = await makeFile(chart, format)
  const { start, end } = heading.dates
  save(blob, `${heading.fileTitle ?? heading.title} ${start} to ${end}.${format === 'jpeg' ? 'jpg' : format}`)
}

async function makeFile(chart: ShownChart, format: Format): Promise<{ heading: Heading; blob: Blob }> {
  const { heading, data, riders } = chart
  if (format === 'csv') return { heading, blob: toCsv(heading, buildTable(data, riders)) }
  if (format === 'xlsx') return { heading, blob: toXlsx(heading, buildTable(data, riders)) }
  const zoomed = zoomedHeading(chart)
  const picture = toSvg({ ...chart, heading: zoomed })
  if (format === 'svg') return { heading: zoomed, blob: new Blob([picture.svg], { type: 'image/svg+xml' }) }
  if (format !== 'pdf') return { heading: zoomed, blob: await toPixels(picture, `image/${format}`, 2) }
  const scale = 3 // sharp on paper
  const jpeg = await toPixels(picture, 'image/jpeg', scale)
  return { heading: zoomed, blob: toPdf(jpeg, picture.width * scale, picture.height * scale) }
}

/** Opens the browser's print window with only this chart, on a page of its own. */
export function printChart(chart: ShownChart): void {
  const { svg } = toSvg({ ...chart, heading: zoomedHeading(chart) })
  const frame = document.createElement('iframe')
  frame.title = 'Print'
  frame.style.cssText = 'position: fixed; width: 0; height: 0; border: 0; visibility: hidden'
  frame.srcdoc =
    '<!doctype html><style>@page { size: landscape; margin: 12mm } body { margin: 0 }' +
    `svg { display: block; max-width: 100%; height: auto; max-height: 100vh }</style>${svg}`
  frame.onload = () => {
    const page = frame.contentWindow!
    page.onafterprint = () => frame.remove()
    page.print()
  }
  document.body.append(frame)
}

/** The heading with the dates that the picture shows. */
export function zoomedHeading({ heading, data, riders, zoom }: ShownChart): Heading {
  const dates = zoom.find((z) => z.dataZoomId.includes('xAxis'))
  if (!isTimeData(data) || dates?.startValue === undefined || dates.endValue === undefined) return heading
  const { startValue, endValue } = dates
  const { linePeriods = [], lineEnds = [], summary } = data
  // After the last period of the chosen dates only a compared range can have one, with dates of its own.
  const late = startValue < summary.periods.length ? undefined : riders.find((r) => linePeriods[r.riderId]?.[startValue])
  const periods = late ? linePeriods[late.riderId] : summary.periods
  const next = periods[endValue + 1]
  return {
    ...heading,
    dates: {
      start: startValue === 0 ? heading.dates.start : (periods[startValue] ?? heading.dates.start),
      end: next ? addDays(next, -1) : late ? lineEnds[late.riderId] : heading.dates.end,
    },
  }
}

function save(blob: Blob, name: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name.replace(/[\\/:*?"<>|]/g, '-') // not allowed in a file name on Windows
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000) // the browser may still be reading it
}
