import { useState } from 'react'
import Popover from '../ui/Popover'

function GearMenu({ settingsActive = false, onOpenSettings, onSignOut }) {
  const [anchor, setAnchor] = useState(null)
  const close = () => setAnchor(null)

  return (
    <>
      <button
        type="button"
        className={`ghost gear-menu-button ${settingsActive ? 'active' : ''}`}
        aria-haspopup="menu"
        aria-expanded={Boolean(anchor)}
        aria-label="Open account and settings menu"
        onClick={(event) => setAnchor(event.currentTarget)}
      >
        <GearIcon />
      </button>
      {anchor ? (
        <Popover
          anchor={anchor}
          onClose={close}
          className="menu"
          role="menu"
          ariaLabel="Account and settings"
        >
          <button
            type="button"
            className="menu-item"
            role="menuitem"
            onClick={() => {
              close()
              onOpenSettings?.()
            }}
          >
            Settings
          </button>
          <button
            type="button"
            className="menu-item"
            role="menuitem"
            onClick={() => {
              close()
              onSignOut?.()
            }}
          >
            Sign out
          </button>
        </Popover>
      ) : null}
    </>
  )
}

function GearIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M10.38 3.18a1 1 0 0 1 .97-.68h1.3a1 1 0 0 1 .97.68l.36 1.17a7.69 7.69 0 0 1 1.37.57l1.1-.52a1 1 0 0 1 1.15.2l.92.92a1 1 0 0 1 .2 1.15l-.52 1.1c.22.43.41.89.57 1.37l1.17.36a1 1 0 0 1 .68.97v1.3a1 1 0 0 1-.68.97l-1.17.36a7.69 7.69 0 0 1-.57 1.37l.52 1.1a1 1 0 0 1-.2 1.15l-.92.92a1 1 0 0 1-1.15.2l-1.1-.52c-.43.22-.89.41-1.37.57l-.36 1.17a1 1 0 0 1-.97.68h-1.3a1 1 0 0 1-.97-.68l-.36-1.17a7.69 7.69 0 0 1-1.37-.57l-1.1.52a1 1 0 0 1-1.15-.2l-.92-.92a1 1 0 0 1-.2-1.15l.52-1.1a7.69 7.69 0 0 1-.57-1.37l-1.17-.36A1 1 0 0 1 2.5 12.65v-1.3a1 1 0 0 1 .68-.97l1.17-.36c.16-.48.35-.94.57-1.37l-.52-1.1a1 1 0 0 1 .2-1.15l.92-.92a1 1 0 0 1 1.15-.2l1.1.52c.43-.22.89-.41 1.37-.57l.36-1.17Z"
        fill="currentColor"
      />
      <circle cx="12" cy="12" r="3.1" fill="var(--surface)" />
    </svg>
  )
}

export default GearMenu
