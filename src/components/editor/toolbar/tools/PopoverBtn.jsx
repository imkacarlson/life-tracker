import { useState } from 'react'
import Popover from '../../../ui/Popover'
import { Btn } from './ToolButton'

/**
 * A toolbar button that opens a picker or menu.
 *
 * @param {(close: () => void) => React.ReactNode} props.children - what goes
 *   inside; call `close` once something is picked
 */
export function PopoverBtn({ popoverClassName, popoverLabel, children, buttonContent, ...btnProps }) {
  const [anchor, setAnchor] = useState(null)
  const close = () => setAnchor(null)

  return (
    <>
      <Btn
        {...btnProps}
        aria-haspopup="true"
        aria-expanded={Boolean(anchor)}
        onActivate={(event) => setAnchor(event.currentTarget)}
      >
        {buttonContent}
      </Btn>
      {anchor ? (
        <Popover
          anchor={anchor}
          onClose={close}
          className={popoverClassName}
          ariaLabel={popoverLabel}
        >
          {children(close)}
        </Popover>
      ) : null}
    </>
  )
}
