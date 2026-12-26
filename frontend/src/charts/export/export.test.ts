import { beforeEach, expect, test, vi } from 'vitest'
import { ADA, BEN, climb, result } from '../../test/chartData'
import type { ChartData } from '../chartData'
import '../EChart' // registers the parts of ECharts
import { downloadChart, printChart, zoomedHeading, type Format, type ShownChart } from './exportChart'
import { toPdf } from './pdf'
import { buildTable } from './table'
import { crc32 } from './xlsx'

const DAYS = ['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04']
const DATA = climb(DAYS, result(1, 0, [100.123, null, 300, 0]), result(2, 0, [50, 60, 70, 80]))
const CHART: ShownChart = {
  heading: { title: 'Climb: Trend', subtitle: 'Daily climb · m', dates: { start: '2026-03-01', end: '2026-03-04' } },
  data: DATA,
  riders: [ADA, BEN],
  settings: { showAverage: false, groupBy: 'metrics' },
  zoom: [],
}
const zoomTo = (startValue: number, endValue: number) => [{ dataZoomId: '\0_ec_\0toolbox-dataZoom_xAxis0', startValue, endValue }]
const TOTALS: ChartData = {
  kind: 'bars',
  metrics: [{ name: 'Distance', unit: 'km' }, { name: 'TSS', unit: 'TSS' }],
  summary: { periods: ['2026-03-01'], results: [result(1, 0, [500]), result(1, 1, [null])] },
}

const saved: { name: string; blob: Blob }[] = []
const fetch = vi.fn()

beforeEach(() => {
  saved.length = 0
  fetch.mockClear()
  vi.stubGlobal('fetch', fetch)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null) // text is measured without it
  let blob: Blob
  URL.createObjectURL = (made) => {
    blob = made as Blob
    return 'blob:test'
  }
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push({ name: this.download, blob })
  })
  return () => vi.restoreAllMocks()
})

/** Keeps the mark at the start of a CSV. */
const decode = (bytes: Uint8Array) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)

async function download(format: Format, chart: Partial<ShownChart> = {}) {
  await downloadChart({ ...CHART, ...chart }, format)
  const { name, blob } = saved.at(-1)!
  const bytes = new Uint8Array(await blob.arrayBuffer())
  return { name, bytes, text: decode(bytes) }
}

/** The files in a zip, each checked against its checksum. */
function unzip(zip: Uint8Array): Record<string, string> {
  const view = new DataView(zip.buffer)
  const files: Record<string, string> = {}
  let at = 0
  while (view.getUint32(at, true) === 0x04034b50) {
    const size = view.getUint32(at + 18, true)
    const nameEnd = at + 30 + view.getUint16(at + 26, true)
    const content = zip.slice(nameEnd, nameEnd + size)
    expect(view.getUint32(at + 14, true)).toBe(crc32(content))
    files[decode(zip.slice(at + 30, nameEnd))] = decode(content)
    at = nameEnd + size
  }
  const end = zip.length - 22
  expect(view.getUint32(end, true)).toBe(0x06054b50)
  expect(view.getUint32(end + 16, true)).toBe(at) // where the directory starts
  return files
}

test('the checksum is the one zip files use', () => {
  expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926) // the published check value
})

test('CSV has the title, dates, riders and units; missing is empty and zero is 0', async () => {
  const { name, text } = await download('csv')
  expect(name).toBe('Climb- Trend 2026-03-01 to 2026-03-04.csv')
  expect(text).toBe(
    '\uFEFFClimb: Trend\r\nDaily climb · m\r\nDates: 01/03/2026 to 04/03/2026\r\n\r\n' +
      'Day,Ada [m],Ben [m]\r\n2026-03-01,100.123,50\r\n2026-03-02,,60\r\n2026-03-03,300,70\r\n2026-03-04,0,80\r\n',
  )
})

test('lines across short gaps are in the picture, and change nothing in the table, CSV or Excel', async () => {
  const joined = { ...DATA, joinsShortGaps: true } as ChartData
  const thin = (svg: string) => svg.match(/<path[^>]*stroke-opacity="0\.35"[^>]*>/g) ?? []
  const [picture, before] = [await download('svg', { data: joined }), await download('svg')]
  expect(thin(picture.text)).toHaveLength(1) // Ada has one gap, and Ben has none
  expect(/ d="([^"]*)"/.exec(thin(picture.text)[0]!)![1]).toMatch(/^M[^ML]*L[^ML]*$/) // straight, from day to day
  expect(thin(before.text)).toHaveLength(0)
  expect(buildTable(joined, [ADA, BEN])).toEqual(buildTable(DATA, [ADA, BEN]))
  for (const format of ['csv', 'xlsx'] as const) {
    expect((await download(format, { data: joined })).bytes).toEqual((await download(format)).bytes)
  }
})

test('CSV text with a comma or quotes stays one cell, and is never a formula', async () => {
  const { text } = await download('csv', { data: TOTALS, riders: [{ ...ADA, name: '=Ada, "A"' }] })
  expect(text).toContain('\r\n"\'=Ada, ""A""",500,\r\n')
})

test('Excel gets real dates and numbers, and names are safe in XML', async () => {
  const { name, bytes } = await download('xlsx', { riders: [{ ...ADA, name: 'Ada & <Co>' }] })
  expect(name).toMatch(/\.xlsx$/)
  const files = unzip(bytes)
  for (const xml of Object.values(files)) {
    expect(new DOMParser().parseFromString(xml, 'application/xml').querySelector('parsererror')).toBeNull()
  }
  const sheet = files['xl/worksheets/sheet1.xml']
  expect(sheet).toContain('Ada &amp; &lt;Co&gt; [m]')
  expect(sheet).toContain('Dates: 01/03/2026 to 04/03/2026')
  expect(sheet).toContain('<row><c s="2"><v>46082</v></c><c><v>100.123</v></c></row>') // 1 March 2026
  expect(sheet).toContain('<row><c s="2"><v>46083</v></c><c/></row>')
})

test('a table has a column for the lowest, the highest and the dots, and totals have a row per rider', () => {
  const data: ChartData = {
    ...climb(['2026-03-02'], result(1, 0, [20], [15], [25]), result(1, 1, [68])),
    kind: 'line',
    granularity: 'week',
    metric: { name: 'Temperature', unit: '°C' },
    dots: { name: 'Weight', unit: 'kg' },
  } as ChartData
  expect(buildTable(data, [ADA])).toEqual({
    columns: ['Week starting', 'Ada [°C]', 'Ada lowest [°C]', 'Ada highest [°C]', 'Ada weight [kg]'],
    rows: [[{ day: '2026-03-02', granularity: 'week' }, 20, 15, 25, 68]],
  })
  expect(buildTable(TOTALS, [ADA])).toEqual({ columns: ['Rider', 'Distance [km]', 'TSS'], rows: [['Ada', 500, null]] })
})

test('SVG is one valid picture with the title, dates, units and only the shown riders', async () => {
  const { text } = await download('svg', { riders: [{ ...BEN, name: 'Ben & Co' }] })
  const svg = new DOMParser().parseFromString(text, 'image/svg+xml')
  expect(svg.querySelector('parsererror')).toBeNull()
  const words = [...svg.querySelectorAll('text')].map((t) => t.textContent)
  expect(words).toEqual(expect.arrayContaining(['Climb: Trend', 'Daily climb · m', '01/03/2026 to 04/03/2026 · Units: m', 'Ben & Co']))
  expect(words).not.toContain('Ada')
  expect(text).not.toMatch(/var\(--|(href|src)="(?!#)|url\((?!#)/) // nothing from outside the file
})

test('the benchmark levels of a radar are named in the picture and have rows in the table', async () => {
  const metrics = ['5 s', '1 min', '5 min'].map((name) => ({ name, unit: 'W' }))
  const data: ChartData = {
    kind: 'radar',
    metrics,
    levels: [{ name: '10th', values: [600, 300, 200] }, { name: '90th', values: [1000, 500, 400] }],
    summary: { periods: ['2026-03-01'], results: metrics.map((_, i) => result(1, i, [900 - i * 300])) },
  }
  expect(buildTable(data, [ADA]).rows).toEqual([
    ['Ada', 900, 600, 300],
    ['10th percentile (benchmark)', 600, 300, 200],
    ['90th percentile (benchmark)', 1000, 500, 400],
  ])
  const { text } = await download('svg', { data, riders: [ADA] })
  const words = [...new DOMParser().parseFromString(text, 'image/svg+xml').querySelectorAll('text')].map((t) => t.textContent)
  expect(words).toEqual(expect.arrayContaining(['Benchmark percentiles', '10th', '90th', 'Ada']))
})

test('a radar of periods: the picture and the Excel file name the periods and have every note', async () => {
  const day = (month: number) => `2024-${String(month).padStart(2, '0')}-01`
  const metrics = ['5 s', '1 min', '5 min'].map((name) => ({ name, unit: 'W' }))
  const data: ChartData = {
    kind: 'radar',
    metrics,
    summary: { periods: [day(1)], results: [1, 2].flatMap((id) => metrics.map((_, i) => result(id, i, [500 + id]))) },
  }
  const riders = [1, 2].map((id) => ({ ...ADA, riderId: id, name: `0${id}/2024`, period: { day: day(id), granularity: 'month' as const } }))
  const missing = Array.from({ length: 40 }, (_, i) => `month-${i}`)
  const notes = ['Showing 2 of 9 months with power', `No power data: ${missing.join(', ')}`]
  const heading = { ...CHART.heading, notes, fileTitle: 'Peak: Power - A/B "C" by month' }

  const { name, text } = await download('svg', { data, riders, heading })
  expect(name).toBe('Peak- Power - A-B -C- by month 2026-03-01 to 2026-03-04.svg')
  const svg = new DOMParser().parseFromString(text, 'image/svg+xml')
  const words = [...svg.querySelectorAll('text')].map((t) => t.textContent)
  expect(words).toEqual(expect.arrayContaining(['01/2024', '02/2024', notes[0]]))
  expect(words.every((line) => line.length <= 130)).toBe(true) // a long note is on several lines
  expect(words.join(' ')).toContain(notes[1])
  const without = await download('svg', { data, riders })
  const height = (picture: string) => Number(/ height="(\d+)"/.exec(picture)![1])
  expect(height(text)).toBeGreaterThan(height(without.text)) // the notes don't cover the chart

  const sheet = unzip((await download('xlsx', { data, riders, heading })).bytes)['xl/worksheets/sheet1.xml']
  for (const note of notes) expect(sheet).toContain(note)
  expect(sheet).toContain('>Month<')
})

test('a zoomed picture shows and names the zoomed dates; the numbers have them all', async () => {
  const zoom = zoomTo(1, 2)
  const picture = await download('svg', { zoom })
  expect(picture.name).toBe('Climb- Trend 2026-03-02 to 2026-03-03.svg')
  expect(picture.text).toContain('02/03/2026 to 03/03/2026')
  expect(picture.text).not.toBe((await download('svg')).text)
  expect((await download('csv', { zoom })).name).toContain('2026-03-01 to 2026-03-04')
})

test('a zoomed picture has round labels on the value axis', async () => {
  const zoom = [...zoomTo(1, 2), { dataZoomId: '\0_ec_\0toolbox-dataZoom_yAxis0', startValue: 28.1234567, endValue: 133.7654321 }]
  const { text } = await download('svg', { zoom })
  const words = [...new DOMParser().parseFromString(text, 'image/svg+xml').querySelectorAll('text')].map((t) => t.textContent!)
  expect(words.filter((word) => /^[\d.,]+$/.test(word))).toEqual(['30', '60', '90', '120'])
})

test.each([
  ['first', 0, [50, 100.123]],
  ['one that a rider has no value in', 1, [60]],
  ['last', 3, [0, 80]],
])('a picture zoomed onto one period has only its points: the %s', async (_, period, expected) => {
  const { name, text } = await download('svg', { zoom: zoomTo(period, period), settings: { showAverage: true, groupBy: 'metrics' } })
  expect(name).toBe(`Climb- Trend ${DAYS[period]} to ${DAYS[period]}.svg`)
  const svg = new DOMParser().parseFromString(text, 'image/svg+xml')
  const heightOf = (node: Element) => Number(node.getAttribute('transform')!.match(/-?[\d.]+/g)!.at(-1))
  // The values of the markers, read against the labels of the value axis.
  const labels = [...svg.querySelectorAll('text[transform]')].filter((t) => /^\d+$/.test(t.textContent!))
  const [low, high] = [labels[0], labels.at(-1)!].map((t) => ({ value: Number(t.textContent), y: heightOf(t) }))
  const values = [...svg.querySelectorAll('path[transform^="matrix"]')]
    .map((path) => low.value + ((heightOf(path) - low.y) / (high.y - low.y)) * (high.value - low.value))
    .sort((a, b) => a - b)
  expect(values).toHaveLength(expected.length)
  values.forEach((value, i) => expect(value).toBeCloseTo(expected[i], 0))
  const lines = [...svg.querySelectorAll('path[stroke-width="2"][fill="none"]')].map((path) => path.getAttribute('d'))
  expect(lines.filter((d) => /[CL]/.test(d!))).toEqual([]) // no line through other periods
  expect(svg.querySelectorAll('path[stroke-width="1.5"]')).toHaveLength(2) // the average lines
})

test('a picture zoomed onto one day has no line across a gap', async () => {
  const data = { ...DATA, joinsShortGaps: true } as ChartData
  const points = async (day: number) => {
    const { text } = await download('svg', { data, riders: [ADA], zoom: zoomTo(day, day) })
    // ECharts keeps the path, but there is no line in it.
    for (const path of text.match(/<path[^>]*stroke-opacity="0\.35"[^>]*>/g) ?? []) expect(path).not.toMatch(/ d="[^"]*L/)
    return text.match(/<path[^>]*transform="matrix/g)?.length ?? 0
  }
  expect([await points(0), await points(1), await points(2)]).toEqual([1, 0, 1]) // the second day is missing
})

test('a zoom that reaches the last week ends on the last day that was asked for', () => {
  const data = { ...DATA, granularity: 'week', summary: { periods: ['2026-02-23', '2026-03-02'], results: [] } } as ChartData
  const dates = (from: number, to: number) => zoomedHeading({ ...CHART, data, zoom: zoomTo(from, to) }).dates
  expect(dates(0, 0)).toEqual({ start: '2026-03-01', end: '2026-03-01' })
  expect(dates(1, 1)).toEqual({ start: '2026-03-02', end: '2026-03-04' })
})

test('every part of the PDF is where its table says', async () => {
  const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 1, 2, 0xff, 0xd9])])
  // One character per byte, so positions in the text are positions in the file.
  const pdf = String.fromCharCode(...new Uint8Array(await toPdf(jpeg, 960, 600).arrayBuffer()))
  const table = Number(/startxref\n(\d+)/.exec(pdf)![1])
  expect(pdf.slice(table, table + 4)).toBe('xref')
  const starts = [...pdf.slice(table).matchAll(/(\d{10}) 00000 n/g)].map((m) => Number(m[1]))
  expect(starts.map((s) => pdf.slice(s, s + 7))).toEqual([1, 2, 3, 4, 5].map((n) => `${n} 0 obj`))
})

test('print opens only the chart, and cleans up after', () => {
  printChart(CHART)
  const frame = document.querySelector('iframe')!
  expect(frame.srcdoc).toContain('Climb: Trend')
  const print = vi.fn()
  frame.contentWindow!.print = print
  frame.onload!(new Event('load'))
  expect(print).toHaveBeenCalledOnce()
  frame.contentWindow!.onafterprint!(new Event('afterprint'))
  expect(document.querySelector('iframe')).toBeNull()
})

test('no export sends a request', async () => {
  await download('csv')
  await download('xlsx')
  await download('svg')
  expect(fetch).not.toHaveBeenCalled()
})

test('in a picture a long title is smaller, and long names of lines stand two in a row', async () => {
  const names = ['Best power 20 min (maximum)', 'Mood: training satisfaction (average)', 'Third', 'Fourth']
  const riders = names.map((name, i) => ({ ...ADA, riderId: i + 1, name }))
  const { text } = await download('svg', { heading: { ...CHART.heading, title: 'T'.repeat(100) }, riders })
  const svg = new DOMParser().parseFromString(text, 'image/svg+xml')
  const find = (name: string) => [...svg.querySelectorAll('text')].find((t) => t.textContent?.startsWith(name))!
  expect(find('TTT').getAttribute('font-size')).toBe('16')
  const place = (name: string) => find(name).parentElement!.getAttribute('transform')!.match(/[\d.]+/g)!.map(Number)
  const [[x1, y1], [x2, y2], [x3, y3]] = [names[0], names[1], names[2]].map(place)
  expect([x2 - x1, y2 - y1]).toEqual([456, 0])
  expect([x3 - x1, y3 - y1]).toEqual([0, 20])
})
