import { IconButton } from '../components/IconButton'
import { CheckIcon, SortIcon } from '../components/icons'
import { Popover } from '../components/Popover'
import styles from '../components/Popover.module.css'
import type { SortOrder } from './state'

const ORDERS: { value: SortOrder; label: string }[] = [
  { value: 'selected', label: 'Sort by Selected' },
  { value: 'name-asc', label: 'Sort by Name A-Z' },
  { value: 'name-desc', label: 'Sort by Name Z-A' },
]

type Props = { value: SortOrder; onChange: (order: SortOrder) => void }

/** A button that opens the list of orders. Choosing one closes the list. */
export function SortMenu({ value, onChange }: Props) {
  return (
    <Popover
      label="Sort riders"
      closeOnChoice
      button={(props) => (
        <IconButton label="Sort riders" {...props}>
          <SortIcon />
        </IconButton>
      )}
    >
      {ORDERS.map((order) => (
        <button
          key={order.value}
          type="button"
          className={styles.choice}
          aria-pressed={order.value === value}
          onClick={() => onChange(order.value)}
        >
          {order.label}
          {order.value === value && <CheckIcon />}
        </button>
      ))}
    </Popover>
  )
}
