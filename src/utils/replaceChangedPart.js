/**
 * Turn the open page into `nextDoc` by replacing only the part that differs, so
 * a cursor outside that part stays where it is. The part runs from the first
 * difference to the last one.
 *
 * @param {import('@tiptap/pm/state').EditorState} state
 * @param {import('@tiptap/pm/model').Node} nextDoc
 * @returns {import('@tiptap/pm/state').Transaction|null} null if nothing differs
 */
export const replaceChangedPart = (state, nextDoc) => {
  const { doc } = state
  const start = doc.content.findDiffStart(nextDoc.content)
  if (start === null) return null

  let { a: end, b: nextEnd } = doc.content.findDiffEnd(nextDoc.content)
  // With repeated text the two searches can run past each other.
  const overlap = start - Math.min(end, nextEnd)
  if (overlap > 0) {
    end += overlap
    nextEnd += overlap
  }

  try {
    const tr = state.tr.replace(start, end, nextDoc.slice(start, nextEnd))
    if (tr.doc.eq(nextDoc)) return tr
  } catch {
    // The two ends don't line up, for example halfway into a list.
  }
  return state.tr.replaceWith(0, doc.content.size, nextDoc.content)
}
