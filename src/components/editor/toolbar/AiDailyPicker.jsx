import { useState } from 'react'

function AiDailyPicker({ onGenerate }) {
  const [date, setDate] = useState(() => new Date())

  const moveBy = (days) => {
    const next = new Date(date)
    next.setDate(next.getDate() + days)
    setDate(next)
  }

  const handleDateInput = (event) => {
    const next = new Date(`${event.target.value}T00:00:00`)
    if (!Number.isNaN(next.getTime())) setDate(next)
  }

  return (
    <div className="ai-daily-picker">
      <div className="ai-daily-date">
        <button type="button" className="ghost" aria-label="Day before" onClick={() => moveBy(-1)}>
          &#8249;
        </button>
        <span>
          {date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
        </span>
        <button type="button" className="ghost" aria-label="Day after" onClick={() => moveBy(1)}>
          &#8250;
        </button>
      </div>
      <input
        type="date"
        aria-label="Date"
        value={date.toLocaleDateString('en-CA')}
        onChange={handleDateInput}
      />
      <button type="button" onClick={() => onGenerate(date)}>
        Write AI Daily
      </button>
    </div>
  )
}

export default AiDailyPicker
