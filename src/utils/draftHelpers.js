// JSONB can reorder object fields. Array order (blocks, rows and marks) matters.
function sameJson(a, b) {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length &&
    keys.every(key => Object.hasOwn(b, key) && sameJson(a[key], b[key]))
}

export const draftMatchesServerContent = (serverRow, draft) =>
  Boolean(serverRow?.content && draft?.content) && sameJson(serverRow.content, draft.content)

// Only retry against the exact server revision we edited. Never infer ancestry
// from device clocks, or round Postgres microseconds to JS milliseconds.
export function classifyDraft(pageId, server, draft) {
  if (!pageId || !server?.updated_at || !Number.isFinite(Date.parse(server.updated_at)) ||
      !draft?.ts || !draft.content || server.content === undefined) return { kind: 'wait' }

  const local = { ...draft, title: draft.title ?? server.title }
  const conflict = detectSaveConflict(pageId, server, local)
  if (!conflict) return { kind: 'saved' }
  if (draft.baseUpdatedAt === server.updated_at) return { kind: 'retry' }
  return { kind: 'conflict', conflict }
}

export const detectConflict = (pageId, server, draft) =>
  classifyDraft(pageId, server, draft).conflict ?? null

/**
 * Decide whether a rejected save (the version check matched zero rows) is a
 * real conflict.
 *
 * Unlike detectConflict, timestamps don't matter here. The save was rejected
 * because another device wrote the page after we loaded it, and our local edit
 * is always "newer" by the clock — comparing times would wave the conflict
 * through and let the next save overwrite the other device's work. The only
 * safe "no conflict" answer is when the server already holds exactly what we
 * were trying to save.
 */
export const detectSaveConflict = (pageId, serverRow, local) => {
  if (!pageId || !serverRow || !local?.content) return null
  const sameTitle = (serverRow.title ?? null) === (local.title ?? null)
  if (sameTitle && draftMatchesServerContent(serverRow, local)) return null
  return {
    pageId,
    draftTs: local.ts,
    serverUpdatedAt: serverRow.updated_at,
    draftContent: local.content,
    draftTitle: local.title,
    serverContent: serverRow.content,
    serverTitle: serverRow.title,
  }
}
