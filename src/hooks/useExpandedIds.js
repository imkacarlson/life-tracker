import { useCallback, useEffect } from 'react'
import { useLocalStorageState } from './useLocalStorageState'

const asArray = (value) => (Array.isArray(value) ? value : [])

/**
 * Which notebooks (or sections) are open in the sidebar, remembered on this
 * device. Going somewhere new opens the notebook and section it is in.
 *
 * @param {string} storageKey
 * @param {string | null} activeId - the one you are in
 * @param {Array<{ id: string }> | null} items - all of them, or null while loading
 */
export function useExpandedIds(storageKey, activeId, items) {
  const [storedIds, setIds] = useLocalStorageState(storageKey, activeId ? [activeId] : [])
  const ids = asArray(storedIds)

  const expand = useCallback(
    (id) => setIds((previous) => (asArray(previous).includes(id) ? previous : [...asArray(previous), id])),
    [setIds],
  )

  const collapse = useCallback(
    (id) => setIds((previous) => asArray(previous).filter((item) => item !== id)),
    [setIds],
  )

  useEffect(() => {
    if (activeId) expand(activeId)
  }, [activeId, expand])

  // Forget deleted ones. Waiting until the list has loaded matters: it is empty
  // at first, and that would forget everything.
  useEffect(() => {
    if (!items) return
    const existing = new Set(items.map((item) => item.id))
    setIds((previous) => {
      const kept = asArray(previous).filter((id) => existing.has(id))
      return kept.length === asArray(previous).length ? previous : kept
    })
  }, [items, setIds])

  return { expandedIds: new Set(ids), expand, collapse }
}
