import { Fragment } from 'react'

/**
 * The rows of a menu, for use inside a Popover.
 *
 * @param {{ label: string, action: () => void, disabled?: boolean }[][]} props.groups -
 *   lists of rows, with a line drawn between one list and the next
 */
function MenuItems({ groups, onClose }) {
  return groups
    .filter((items) => items.length > 0)
    .map((items, index) => (
      <Fragment key={items[0].label}>
        {index > 0 ? <div className="menu-divider" /> : null}
        {items.map(({ label, action, disabled }) => (
          <button
            key={label}
            type="button"
            role="menuitem"
            className="menu-item"
            disabled={disabled}
            onClick={() => {
              onClose()
              action()
            }}
          >
            {label}
          </button>
        ))}
      </Fragment>
    ))
}

export default MenuItems
