import { init, type EChartsCoreOption } from 'echarts/core'
import { SHAPE_PATHS } from '../../riders/shapes'
import { legendNote, type ChartData, type ChartLine } from '../chartData'
import type { ZoomRange } from '../EChart'
import { buildOption, readTheme, zoomedOption, type ChartSettings } from '../options'
import { datesText, levelsOf, unitsText, type Heading } from './table'
import { escapeXml } from './xml'

/** The same size on every screen, whatever the size of the card. */
const WIDTH = 960
const PLOT_HEIGHT = 440
const MARGIN = 24
const PLOT_TOP = 92
const NOTE_ROW = 18
/** About as many as fit beside each other. */
const NOTE_CHARACTERS = 130
const LEGEND_ROW = 20
const LEGEND_COLUMNS = 4
/** A longer name, such as that of a metric, would run into the next column. */
const LEGEND_CHARACTERS = 30
/** About as many as fit in a title of 20 pixels. */
const TITLE_CHARACTERS = 80

// A picture can't load the app's own font. These are on every computer, so the text has the width it was laid out for.
const FONT = "'Segoe UI', Arial, sans-serif"

export type Picture = { svg: string; width: number; height: number }

type Props = {
  heading: Heading
  data: ChartData
  /** The riders shown in the chart. */
  riders: ChartLine[]
  settings: ChartSettings
  /** The part of the chart that is zoomed in on. */
  zoom: ZoomRange[]
}

/** The chart as an SVG file, with everything a reader needs beside it: title, dates, units and riders. */
export function toSvg({ heading, data, riders, settings, zoom }: Props): Picture {
  const theme = readTheme()
  const plotWidth = WIDTH - 2 * MARGIN
  const option = { ...buildOption(data, riders, settings), animation: false, textStyle: { fontFamily: FONT } }
  const notes = (heading.notes ?? []).flatMap(wrap)
  const plotTop = PLOT_TOP + notes.length * NOTE_ROW
  const legendTop = plotTop + PLOT_HEIGHT + 24
  const levels = levelsOf(data)
  const legendColumns = riders.some((r) => r.name.length > LEGEND_CHARACTERS) ? LEGEND_COLUMNS / 2 : LEGEND_COLUMNS
  const levelsTop = legendTop + Math.ceil(riders.length / legendColumns) * LEGEND_ROW
  const height = levelsTop + (levels.length > 0 ? LEGEND_ROW : 0) + 12
  const units = unitsText(data)
  const text = (y: number, size: number, color: string, content: string, weight = 400) =>
    `<text x="${MARGIN}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${color}">${escapeXml(content)}</text>`
  const legend = riders.map((rider, i) => {
    const x = MARGIN + (i % legendColumns) * (plotWidth / legendColumns)
    const y = legendTop + Math.floor(i / legendColumns) * LEGEND_ROW
    const note = legendNote(data, rider.riderId, settings.showAverage)
    return (
      `<g transform="translate(${x} ${y})"><path d="${SHAPE_PATHS[rider.shape]}" fill="${theme.riders[rider.color]}"/>` +
      `<text x="18" y="10" font-size="12" fill="${theme.text}">${escapeXml(note ? `${rider.name} · ${note}` : rider.name)}</text></g>`
    )
  })
  // What the shaded rings mean.
  const levelNames = levels.map(
    ({ name }, i) =>
      `<g transform="translate(${MARGIN + 150 + i * 70} ${levelsTop})"><rect width="12" height="12" rx="3" fill="${theme.levels[i]}" stroke="${theme.grid}"/>` +
      `<text x="18" y="10" font-size="12" fill="${theme.muted}">${escapeXml(name)}</text></g>`,
  )
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" font-family="${FONT}">` +
    `<rect width="100%" height="100%" fill="#ffffff"/>` +
    text(36, Math.min(20, (20 * TITLE_CHARACTERS) / heading.title.length), theme.text, heading.title, 600) +
    text(56, 13, theme.muted, heading.subtitle) +
    text(76, 13, theme.muted, datesText(heading.dates) + (units && ` · Units: ${units}`)) +
    notes.map((note, i) => text(94 + i * NOTE_ROW, 13, theme.muted, note)).join('') +
    `<g transform="translate(${MARGIN} ${plotTop})">${drawPlot(option, plotWidth, zoom)}</g>` +
    legend.join('') +
    (levels.length > 0 ? text(levelsTop + 10, 12, theme.muted, 'Benchmark percentiles') : '') +
    `${levelNames.join('')}</svg>`
  return { svg, width: WIDTH, height }
}

/** SVG text doesn't wrap, and a note can name many months. */
function wrap(note: string): string[] {
  const lines = ['']
  for (const word of note.split(' ')) {
    const longer = `${lines.at(-1)} ${word}`.trim()
    if (longer.length > NOTE_CHARACTERS) lines.push(word)
    else lines[lines.length - 1] = longer
  }
  return lines
}

/** Drawn again outside the page, so the chart on the screen doesn't move. */
function drawPlot(option: EChartsCoreOption, width: number, zoom: ZoomRange[]): string {
  const chart = init(null, null, { renderer: 'svg', ssr: true, width, height: PLOT_HEIGHT })
  try {
    chart.setOption(option)
    if (zoom.length > 0) {
      chart.dispatchAction({ type: 'dataZoom', batch: zoom })
      chart.setOption(zoomedOption(option, zoom))
    }
    return chart.renderToSVGString()
  } finally {
    chart.dispose()
  }
}

/** The picture as pixels, `scale` for each unit of its size. */
export async function toPixels({ svg, width, height }: Picture, type: 'image/png' | 'image/jpeg', scale: number): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = width * scale
    canvas.height = height * scale
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
    return await new Promise((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The browser made no picture'))), type, 0.95),
    )
  } finally {
    URL.revokeObjectURL(url)
  }
}
