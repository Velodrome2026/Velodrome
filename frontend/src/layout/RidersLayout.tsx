import { useRef } from 'react'
import { flushSync } from 'react-dom'
import { Outlet } from 'react-router'
import { Button } from '../components/Button'
import { MenuIcon } from '../components/icons'
import { useRiders } from '../riders/riders'
import { RidersPanel } from '../riders/RidersPanel'
import styles from './RidersLayout.module.css'

/** The riders panel with a page beside it, for Dashboard and Maps. When the panel is closed, the page gets its room. */
export function RidersLayout() {
  const { isPanelOpen, setPanelOpen } = useRiders()
  const openButton = useRef<HTMLButtonElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)

  /** The button that was clicked disappears, so the keyboard focus moves to the one that undoes it. */
  function show(open: boolean) {
    flushSync(() => setPanelOpen(open))
    const next = open ? closeButton : openButton
    next.current?.focus()
  }

  return (
    <div className={styles.layout}>
      {isPanelOpen && <RidersPanel onClose={() => show(false)} closeButtonRef={closeButton} />}
      <div className={styles.page}>
        {!isPanelOpen && (
          <div className={styles.reopen}>
            <Button ref={openButton} icon={<MenuIcon />} aria-expanded={false} onClick={() => show(true)}>
              Cyclists
            </Button>
          </div>
        )}
        <Outlet />
      </div>
    </div>
  )
}
