import { useState } from 'react'

/**
 * For the menu or popover of a list row. A closed antd overlay costs forty times as much as the button that opens it,
 * and a list pays that for every row, so the overlay is built on the first click.
 */
export function useOnDemandOverlay() {
  const [open, setOpen] = useState<boolean>()
  const built = open !== undefined

  return {
    built,
    overlayProps: { open, onOpenChange: setOpen },
    // The first click moves the button into the overlay, which makes it a new element: autoFocus gives it the focus back.
    triggerProps: built ? { autoFocus: true } : { onClick: () => setOpen(true) },
    close: () => setOpen(false),
  }
}
