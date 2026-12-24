import { datesText, type Cell, type Heading, type Table } from './table'
import { escapeXml } from './xml'

/*
 * An Excel file is a zip of XML files. One sheet with text, numbers and dates needs only the parts below, so there is
 * no library for it.
 */

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const RELS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006'
const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml'

/** Positions in `cellXfs` below. */
const STYLES = { bold: 1, date: 2 }

const PARTS = {
  '[Content_Types].xml': `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${TYPE}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${TYPE}.styles+xml"/></Types>`,
  '_rels/.rels': `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${RELS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  'xl/workbook.xml': `<workbook xmlns="${MAIN}" xmlns:r="${RELS}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${RELS}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${RELS}/styles" Target="styles.xml"/></Relationships>`,
  'xl/styles.xml': `<styleSheet xmlns="${MAIN}"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/><xf fontId="1" applyFont="1"/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs></styleSheet>`,
}

export function toXlsx({ title, subtitle, dates }: Heading, { columns, rows }: Table): Blob {
  const heading = [[title], [subtitle], [`Dates: ${datesText(dates)}`], []]
  const bold = [0, heading.length] // the title and the names of the columns
  const lines: Cell[][] = [...heading, columns, ...rows]
  const sheetRows = lines.map((line, i) => `<row>${line.map((c) => cellXml(c, bold.includes(i))).join('')}</row>`)
  const sheet = `<worksheet xmlns="${MAIN}"><cols><col min="1" max="${columns.length}" width="18" customWidth="1"/></cols><sheetData>${sheetRows.join('')}</sheetData></worksheet>`
  const files = Object.entries({ ...PARTS, 'xl/worksheets/sheet1.xml': sheet })
  return new Blob([zip(files.map(([name, xml]) => [name, XML + xml]))], { type: `${TYPE}.sheet` })
}

function cellXml(cell: Cell, isBold: boolean): string {
  if (cell === null) return '<c/>'
  if (typeof cell === 'number') return `<c><v>${cell}</v></c>`
  if (typeof cell === 'object') return `<c s="${STYLES.date}"><v>${excelDay(cell.day)}</v></c>`
  const style = isBold ? ` s="${STYLES.bold}"` : ''
  return `<c t="inlineStr"${style}><is><t xml:space="preserve">${escapeXml(cell)}</t></is></c>`
}

/** Excel counts days from 30 December 1899. */
const excelDay = (day: string) => (Date.parse(`${day}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86_400_000

/** A zip without compression. */
function zip(files: [name: string, content: string][]): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder()
  const parts: Uint8Array[] = []
  const directory: Uint8Array[] = []
  let offset = 0
  for (const [name, content] of files) {
    const nameBytes = encoder.encode(name)
    const bytes = encoder.encode(content)
    // Version 2.0, names in UTF-8, stored as is, 1 January 1980.
    const common = [...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc32(bytes)), ...u32(bytes.length), ...u32(bytes.length), ...u16(nameBytes.length), ...u16(0)]
    const header = Uint8Array.from([...u32(0x04034b50), ...common, ...nameBytes])
    directory.push(Uint8Array.from([...u32(0x02014b50), ...u16(20), ...common, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset), ...nameBytes]))
    parts.push(header, bytes)
    offset += header.length + bytes.length
  }
  const directorySize = directory.reduce((sum, d) => sum + d.length, 0)
  const end = Uint8Array.from([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(directorySize), ...u32(offset), ...u16(0)])
  return concat([...parts, ...directory, end])
}

const u16 = (n: number) => [n & 0xff, (n >>> 8) & 0xff]
const u32 = (n: number) => [...u16(n), ...u16(n >>> 16)]

/** The checksum that a zip keeps of every file. */
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function concat(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const all = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0))
  let offset = 0
  for (const part of parts) {
    all.set(part, offset)
    offset += part.length
  }
  return all
}
