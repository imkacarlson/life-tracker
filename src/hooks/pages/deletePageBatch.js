import { collectAllImagePaths } from '../../utils/imageCleanup'

// Ids travel in the request URL, so keep each request to a safe length.
const CHUNK_SIZE = 50

/**
 * Deletes several pages and reports exactly which ones are gone. A failed
 * request doesn't stop the rest. The database calls are passed in so this can
 * be unit-tested.
 *
 * @param {string[]} pageIds
 * @param {object} db - each call takes a list of ids and resolves to { data, error }
 * @param {Function} db.fetchContents - rows with { id, content }
 * @param {Function} db.deleteRows
 * @param {Function} db.fetchExisting - rows with { id } for pages still on the server
 * @returns {Promise<{ deletedIds: string[], imagePaths: string[], errorMessage: string|null }>}
 */
export async function deletePageBatch(pageIds, { fetchContents, deleteRows, fetchExisting }) {
  const deletedIds = []
  const deletedRows = []
  let errorMessage = null

  for (let start = 0; start < pageIds.length; start += CHUNK_SIZE) {
    const ids = pageIds.slice(start, start + CHUNK_SIZE)

    // Read the content first: once the rows are gone we can't tell which
    // images they used.
    const contents = await fetchContents(ids)
    if (contents.error) {
      errorMessage ??= contents.error.message
      continue
    }

    let gone = ids
    const { error } = await deleteRows(ids)
    if (error) {
      errorMessage ??= error.message
      // The delete may have gone through even though its reply was lost, so ask
      // the server. If that fails too, assume nothing was deleted.
      const existing = await fetchExisting(ids)
      const remaining = new Set(existing.error ? ids : existing.data.map((row) => row.id))
      gone = ids.filter((id) => !remaining.has(id))
    }

    const goneIds = new Set(gone)
    deletedIds.push(...gone)
    deletedRows.push(...contents.data.filter((row) => goneIds.has(row.id)))
  }

  return { deletedIds, imagePaths: collectAllImagePaths(deletedRows), errorMessage }
}
