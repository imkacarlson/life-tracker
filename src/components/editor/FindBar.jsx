import { ChevronDownIcon, ChevronUpIcon, CloseIcon } from './ToolbarIcons'

const describeMatches = ({ query, matches, index }) => {
  if (!query) return ''
  return matches.length > 0 ? `${index + 1} of ${matches.length}` : 'No matches'
}

function FindBar({
  inputRef,
  findQuery,
  findStatus,
  onFindQueryChange,
  onFindPrev,
  onFindNext,
  onClose,
}) {
  return (
    <div className="find-bar">
      <input
        ref={inputRef}
        autoFocus
        type="text"
        className="find-input"
        placeholder="Find in page"
        aria-label="Find in page"
        value={findQuery}
        onChange={(event) => onFindQueryChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'F3') {
            event.preventDefault()
            if (event.shiftKey) {
              onFindPrev()
            } else {
              onFindNext()
            }
          } else if (event.key === 'Enter' && event.shiftKey) {
            event.preventDefault()
            onFindPrev()
          } else if (event.key === 'Enter') {
            event.preventDefault()
            onFindNext()
          } else if (event.key === 'Escape') {
            event.preventDefault()
            // Escape closes only this, not what is behind it (Settings).
            event.stopPropagation()
            onClose()
          }
        }}
      />
      <span className="find-count" role="status">
        {describeMatches(findStatus)}
      </span>
      <button
        type="button"
        className="toolbar-btn"
        aria-label="Previous match"
        title="Previous match"
        onClick={onFindPrev}
        disabled={findStatus.matches.length === 0}
      >
        <ChevronUpIcon />
      </button>
      <button
        type="button"
        className="toolbar-btn"
        aria-label="Next match"
        title="Next match"
        onClick={onFindNext}
        disabled={findStatus.matches.length === 0}
      >
        <ChevronDownIcon />
      </button>
      <button
        type="button"
        className="toolbar-btn"
        aria-label="Close find"
        title="Close find"
        onClick={onClose}
      >
        <CloseIcon />
      </button>
    </div>
  )
}

export default FindBar
