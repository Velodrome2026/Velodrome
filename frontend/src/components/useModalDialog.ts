import { useEffect, useLayoutEffect, useRef } from 'react'

/**
 * A window over the page, in the browser's own `<dialog>`: spread `dialogProps` on it and render it only while it is
 * open. While `isBusy` it stays open, or a save that fails would have nowhere to say so.
 */
export function useModalDialog(isBusy: boolean, onClose: () => void) {
  const dialog = useRef<HTMLDialogElement>(null)
  const isDone = useRef(false)
  // Before the effects of what is inside, which may put the cursor in a field.
  useLayoutEffect(() => {
    if (!dialog.current!.open) dialog.current!.showModal()
  }, [])
  // Chrome lets a page refuse `cancel` only once, so Escape is stopped before it gets there. The focus may be on
  // nothing then: what had it can be off.
  useEffect(() => {
    if (!isBusy) return
    const stopEscape = (e: KeyboardEvent) => e.key === 'Escape' && e.preventDefault()
    document.addEventListener('keydown', stopEscape, true)
    return () => document.removeEventListener('keydown', stopEscape, true)
  }, [isBusy])

  /** Also closes it while busy. The browser gives the focus back to the button that opened it. */
  function close() {
    isDone.current = true
    dialog.current!.close()
  }

  /** Not every way to close it is a key: a phone has a gesture. */
  function handleClose() {
    if (isBusy && !isDone.current) dialog.current!.showModal()
    else onClose()
  }

  return {
    close,
    dialogProps: {
      ref: dialog,
      onCancel: (e: { preventDefault: () => void }) => isBusy && e.preventDefault(),
      onClose: handleClose,
    },
  }
}
