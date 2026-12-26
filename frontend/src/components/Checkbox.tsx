import styles from './Checkbox.module.css'

type Props = {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}

/** A tick box with its label beside it. */
export const Checkbox = ({ label, checked, onChange }: Props) => (
  <label className={styles.checkbox}>
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    {label}
  </label>
)
