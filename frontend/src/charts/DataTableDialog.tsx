import { useEffect, useId, useRef } from 'react'
import { Button } from '../components/Button'
import styles from './DataTableDialog.module.css'
import { cellText, datesText, type Heading, type Table } from './export/table'

type Props = {
  heading: Heading
  table: Table
  /** Also runs on Escape. */
  onClose: () => void
}

/** The numbers behind a chart, over the page. */
export function DataTableDialog({ heading, table, onClose }: Props) {
  const titleId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (!dialog.current!.open) dialog.current!.showModal()
  }, [])
  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby={titleId} onClose={onClose}>
      <div className={styles.top}>
        <div>
          <h2 id={titleId} className={styles.title}>
            {heading.title}
          </h2>
          <p className={styles.subtitle}>{heading.subtitle}</p>
          <p className={styles.subtitle}>{datesText(heading.dates)}</p>
          {heading.notes?.map((note) => (
            <p key={note} className={styles.subtitle}>
              {note}
            </p>
          ))}
        </div>
        <Button onClick={() => dialog.current!.close()}>Close</Button>
      </div>
      {/* Reachable with the keyboard, so the arrow keys scroll it. */}
      <div className={styles.scroll} tabIndex={0} role="group" aria-label="Data">
        <table className={styles.table}>
          <thead>
            <tr>
              {table.columns.map((column, i) => (
                <th key={i} scope="col">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map(([name, ...cells], i) => (
              <tr key={i}>
                <th scope="row">{cellText(name)}</th>
                {cells.map((cell, j) => (
                  <td key={j}>{cellText(cell)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </dialog>
  )
}
