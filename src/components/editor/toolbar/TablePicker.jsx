import { useState } from 'react'

const GRID_SIZE = 5
const CELLS = Array.from({ length: GRID_SIZE * GRID_SIZE }, (_, index) => ({
  rows: Math.floor(index / GRID_SIZE) + 1,
  cols: (index % GRID_SIZE) + 1,
}))

/** Pick a table size: the cell you tap is the table's bottom-right corner. */
function TablePicker({ onInsert }) {
  const [size, setSize] = useState({ rows: 2, cols: 2 })

  return (
    <>
      <div className="table-picker-grid">
        {CELLS.map(({ rows, cols }) => (
          <button
            key={`${rows}-${cols}`}
            type="button"
            className={`table-picker-cell ${rows <= size.rows && cols <= size.cols ? 'active' : ''}`}
            aria-label={`${rows} rows by ${cols} columns`}
            onMouseEnter={() => setSize({ rows, cols })}
            onFocus={() => setSize({ rows, cols })}
            onClick={() => onInsert(rows, cols)}
          />
        ))}
      </div>
      <p className="table-picker-label">
        {size.rows} × {size.cols}
      </p>
    </>
  )
}

export default TablePicker
