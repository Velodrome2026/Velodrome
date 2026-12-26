import styles from './Checkbox.module.css'

type Props = {
  label: string
  checked: boolean
  /** It can't be changed. The keyboard still reaches it, so the label should say why. */
  isOff?: boolean
  onChange: (checked: boolean) => void
}

/** A tick box with its label beside it. */
export const Checkbox = ({ label, checked, isOff = false, onChange }: Props) => (
  <label className={styles.checkbox} data-off={isOff}>
    <input
      type="checkbox"
      checked={checked}
      aria-disabled={isOff || undefined}
      onChange={(e) => !isOff && onChange(e.target.checked)}
    />
    {label}
  </label>
)
