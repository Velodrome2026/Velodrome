import { useRef, useState, type ReactNode } from 'react'
import styles from './Popover.module.css'

type ButtonProps = { 'aria-expanded': boolean; onClick: () => void }

type Props = {
  /** Names the box for screen readers. */
  label: string
  /** The button that opens the box: spread the props on it. */
  button: (props: ButtonProps) => ReactNode
  /** For a list of choices: choosing one closes the box. */
  closeOnChoice?: boolean
  children: ReactNode
}

/** A button that opens a small box under it. Escape, or leaving the box, closes it. */
export function Popover({ label, button, closeOnChoice = false, children }: Props) {
  const [isOpen, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  function close() {
    setOpen(false)
    root.current?.querySelector('button')?.focus() // the first one: the box comes after it
  }

  return (
    <div
      ref={root}
      className={styles.popover}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !isOpen) return
        e.preventDefault() // or it also closes the window that the box is in
        close()
      }}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}
    >
      {button({ 'aria-expanded': isOpen, onClick: () => setOpen(!isOpen) })}
      {isOpen && (
        // tabIndex: a click on the edge of the box keeps the focus inside, so it doesn't close.
        <div
          className={styles.box}
          role="group"
          aria-label={label}
          tabIndex={-1}
          onClick={(e) => closeOnChoice && (e.target as Element).closest('button') && close()}
        >
          {children}
        </div>
      )}
    </div>
  )
}
