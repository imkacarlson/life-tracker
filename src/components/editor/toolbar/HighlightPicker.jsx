function HighlightPicker({ colors, currentColor, onPick }) {
  return (
    <>
      <div className="swatch-grid highlight-grid">
        {colors.flat().map((swatch) => (
          <button
            key={swatch.label}
            type="button"
            className={`swatch ${swatch.value === currentColor ? 'active' : ''}`}
            aria-pressed={swatch.value === currentColor}
            style={{ backgroundColor: swatch.value }}
            onClick={() => onPick(swatch.value)}
            aria-label={swatch.label}
            title={swatch.label}
          />
        ))}
      </div>
      <button type="button" className="menu-item" onClick={() => onPick(null)}>
        No color
      </button>
    </>
  )
}

export default HighlightPicker
