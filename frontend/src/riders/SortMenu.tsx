import { useRef, useState } from 'react'
import { IconButton } from '../components/IconButton'
import { CheckIcon, SortIcon } from '../components/icons'
import styles from './SortMenu.module.css'
import type { SortOrder } from './state'

const ORDERS: { value: SortOrder; label: string }[] = [
  { value: 'selected', label: 'Sort by Selected' },
  { value: 'name-asc', label: 'Sort by Name A-Z' },
  { value: 'name-desc', label: 'Sort by Name Z-A' },
]

type Props = { value: SortOrder; onChange: (order: SortOrder) => void }

/** A button that opens the list of orders. Choosing one, Escape, or leaving it closes the list. */
export function SortMenu({ value, onChange }: Props) {
  const [isOpen, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)

  function close() {
    setOpen(false)
    button.current?.focus()
  }

  return (
    <div
      className={styles.menu}
      onKeyDown={(e) => e.key === 'Escape' && isOpen && close()}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}
    >
      <IconButton ref={button} label="Sort riders" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
        <SortIcon />
      </IconButton>
      {isOpen && (
        // tabIndex: a click on the edge of the list keeps the focus inside, so it doesn't close.
        <div className={styles.orders} role="group" aria-label="Sort riders" tabIndex={-1}>
          {ORDERS.map((order) => (
            <button
              key={order.value}
              type="button"
              className={styles.order}
              aria-pressed={order.value === value}
              onClick={() => {
                onChange(order.value)
                close()
              }}
            >
              {order.label}
              {order.value === value && <CheckIcon />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
