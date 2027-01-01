import { useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { autoUpdate, computePosition, flip, offset, shift } from '@floating-ui/dom'
import { useCloseOnBack } from '../../hooks/useCloseOnBack'
import { useCloseOnPageChange } from '../../hooks/useCloseOnPageChange'
import { isTouchOnlyDevice } from '../../utils/device'
import { isKeyboardShown } from '../../utils/keyboardShown'

// Keep typing focus in the editor while you use a picker. On a phone we only do
// this when the keyboard is already open, or the tap would open it.
const keepEditorFocus = (event) => {
  if (event.target.closest('input, select, textarea')) return
  if (!isTouchOnlyDevice() || isKeyboardShown()) event.preventDefault()
}

// Right-clicking somewhere else closes this menu and opens the one for that spot.
const rightClickUnderneath = ({ clientX, clientY }) => {
  setTimeout(() => {
    document
      .elementFromPoint(clientX, clientY)
      ?.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX, clientY }),
      )
  })
}

/**
 * The one floating panel behind every menu and picker. It opens next to
 * `anchor` and stays on screen. Tapping anywhere else, Escape, or Android's Back
 * button closes it.
 *
 * @param {Element | { x: number, y: number }} props.anchor - what to open next
 *   to: the button that opened it, or a point such as the mouse position
 * @param {string} [props.className] - "menu" for a list of actions
 */
function Popover({ anchor, onClose, className = '', role, ariaLabel, children }) {
  const panelRef = useRef(null)
  useCloseOnBack(true, onClose)
  useCloseOnPageChange(onClose)

  useLayoutEffect(() => {
    const panel = panelRef.current
    const reference =
      anchor instanceof Element
        ? anchor
        : { getBoundingClientRect: () => new DOMRect(anchor.x, anchor.y, 0, 0) }

    return autoUpdate(reference, panel, async () => {
      const { x, y } = await computePosition(reference, panel, {
        strategy: 'fixed',
        placement: 'bottom-start',
        // crossAxis: a long menu may cover its button rather than leave the screen.
        middleware: [
          offset(4),
          flip({ padding: 8 }),
          shift({ padding: 8, crossAxis: true }),
        ],
      })
      panel.style.left = `${x}px`
      panel.style.top = `${y}px`
      panel.style.visibility = 'visible'
    })
  }, [anchor])

  return createPortal(
    <>
      <div
        className="popover-backdrop"
        onMouseDown={keepEditorFocus}
        onClick={onClose}
        onContextMenu={(event) => {
          event.preventDefault()
          onClose()
          rightClickUnderneath(event)
        }}
      />
      <div
        ref={panelRef}
        className={`popover ${className}`}
        role={role}
        aria-label={ariaLabel}
        onMouseDown={keepEditorFocus}
      >
        {children}
      </div>
    </>,
    document.body,
  )
}

export default Popover
