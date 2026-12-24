import { IconButton } from '../components/IconButton'
import { DownloadIcon } from '../components/icons'
import { Popover } from '../components/Popover'
import styles from './ExportMenu.module.css'
import type { Format } from './export/exportChart'

const FORMATS: { format: Format; label: string }[] = [
  { format: 'png', label: 'Download PNG' },
  { format: 'jpeg', label: 'Download JPEG' },
  { format: 'svg', label: 'Download SVG' },
  { format: 'pdf', label: 'Download PDF' },
  { format: 'csv', label: 'Download CSV' },
  { format: 'xlsx', label: 'Download Excel' },
]

type Props = { onViewTable: () => void; onPrint: () => void; onDownload: (format: Format) => void }

/** What can be done with a chart's data: see it as a table, print it, or download it. */
export function ExportMenu({ onViewTable, onPrint, onDownload }: Props) {
  const item = (label: string, onClick: () => void) => (
    <button key={label} type="button" className={styles.item} onClick={onClick}>
      {label}
    </button>
  )
  return (
    <Popover
      label="Table, print and download"
      closeOnChoice
      button={(props) => (
        <IconButton label="Table, print and download" {...props}>
          <DownloadIcon />
        </IconButton>
      )}
    >
      {item('View data table', onViewTable)}
      {item('Print chart', onPrint)}
      {FORMATS.map(({ format, label }) => item(label, () => onDownload(format)))}
    </Popover>
  )
}
