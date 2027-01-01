import { useEffect, useState } from 'react'
import { getChecker } from '../../../lib/spellChecker'

const MAX_SUGGESTIONS = 5

/** What you can do about a misspelled word, at the top of the right-click menu. */
function SpellingItems({ editor, misspelling, onClose, onAddCustomWord }) {
  const { word, from, to } = misspelling
  // null until the dictionary has answered.
  const [suggestions, setSuggestions] = useState(null)

  useEffect(() => {
    let cancelled = false
    getChecker()
      .then((checker) => checker.suggest(word) ?? [])
      .catch(() => [])
      .then((words) => {
        if (!cancelled) setSuggestions(words.slice(0, MAX_SUGGESTIONS))
      })
    return () => {
      cancelled = true
    }
  }, [word])

  const replaceWord = (suggestion) => {
    onClose()
    editor.chain().focus().insertContentAt({ from, to }, suggestion).run()
  }

  const addToDictionary = () => {
    onClose()
    editor.storage.spellcheck.addCustomWord(word)
    onAddCustomWord?.(word)
  }

  const ignoreWord = () => {
    onClose()
    editor.storage.spellcheck.ignoreWord(word)
  }

  return (
    <>
      {suggestions?.map((suggestion) => (
        <button
          key={suggestion}
          type="button"
          role="menuitem"
          className="menu-item suggestion"
          onClick={() => replaceWord(suggestion)}
        >
          {suggestion}
        </button>
      ))}
      {suggestions?.length === 0 ? <p className="menu-note">No suggestions</p> : null}
      <button type="button" role="menuitem" className="menu-item" onClick={addToDictionary}>
        Add to dictionary
      </button>
      <button type="button" role="menuitem" className="menu-item" onClick={ignoreWord}>
        Ignore
      </button>
      <div className="menu-divider" />
    </>
  )
}

export default SpellingItems
