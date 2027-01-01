import { useId, useLayoutEffect, useRef } from 'react'
import { useCloseOnPageChange } from '../../hooks/useCloseOnPageChange'

/**
 * The one dialog box. It uses the browser's own <dialog>, which keeps keyboard
 * focus inside, and lets Escape and Android's Back button close it.
 *
 * Leave out `onClose` for a dialog that must be answered.
 */
function Dialog({ title, onClose, children }) {
  const dialogRef = useRef(null)
  const titleId = useId()
  const pressStartedOutsideRef = useRef(false)
  useCloseOnPageChange(onClose)

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return (
    <dialog
      ref={dialogRef}
      className="dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        onClose?.()
      }}
      onClose={() => {
        // The browser can force a dialog shut on a second Back press. Bring it
        // back if it still needs an answer.
        if (dialogRef.current.open) return
        if (onClose) onClose()
        else dialogRef.current.showModal()
      }}
      // Only a click that starts and ends outside the box closes it, so dragging
      // to select text can't.
      onPointerDown={(event) => {
        pressStartedOutsideRef.current = event.target === dialogRef.current
      }}
      onClick={(event) => {
        if (pressStartedOutsideRef.current && event.target === dialogRef.current) onClose?.()
      }}
    >
      <div className="dialog-box">
        <h2 id={titleId}>{title}</h2>
        {children}
      </div>
    </dialog>
  )
}

export default Dialog
