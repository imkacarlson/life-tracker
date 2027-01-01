import { useRef } from 'react'
import { STANDARD_SHADING_COLORS } from './toolConstants'
import { buildThemeRows } from './toolHelpers'

const THEME_COLORS = buildThemeRows().flat()

function ShadingPicker({ currentColor, onPick }) {
  const customInputRef = useRef(null)

  const renderSwatch = (color, label) => (
    <button
      key={label}
      type="button"
      className={`swatch ${currentColor?.toLowerCase() === color.toLowerCase() ? 'active' : ''}`}
      style={{ backgroundColor: color }}
      onClick={() => onPick(color)}
      aria-label={label}
    />
  )

  return (
    <>
      <p className="popover-heading">Theme colors</p>
      <div className="swatch-grid shading-grid">
        {THEME_COLORS.map((color, index) => renderSwatch(color, `Theme color ${index + 1}`))}
      </div>
      <p className="popover-heading">Standard colors</p>
      <div className="swatch-grid shading-grid">
        {STANDARD_SHADING_COLORS.map((color, index) =>
          renderSwatch(color, `Standard color ${index + 1}`),
        )}
      </div>
      <button type="button" className="menu-item" onClick={() => onPick(null)}>
        No color
      </button>
      <button type="button" className="menu-item" onClick={() => customInputRef.current?.click()}>
        More colors…
      </button>
      <input
        ref={customInputRef}
        type="color"
        className="visually-hidden"
        tabIndex={-1}
        onChange={(event) => onPick(event.target.value, { keepOpen: true })}
        aria-label="Custom shading color"
      />
    </>
  )
}

export default ShadingPicker
