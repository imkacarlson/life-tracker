import { supabase } from '../../lib/supabase'
import { runSupabaseQueryWithRetry } from '../../utils/supabaseRetry'
import { remapCopiedContents } from './remapCopiedContent'

// Pages can be big, so send them a few at a time.
const PAGES_PER_REQUEST = 20

/** "Plans" becomes "Plans (1)" if the notebook already has a "Plans". */
export function pickUniqueTitle(title, takenTitles) {
  const taken = new Set(takenTitles)
  if (!taken.has(title)) return title
  let number = 1
  while (taken.has(`${title} (${number})`)) number += 1
  return `${title} (${number})`
}

async function insertPages(pages) {
  for (let start = 0; start < pages.length; start += PAGES_PER_REQUEST) {
    const { error } = await supabase
      .from('pages')
      .insert(pages.slice(start, start + PAGES_PER_REQUEST))
    if (error) throw error
  }
}

/**
 * Copy a section and all its pages, and give back the new section. Links between
 * the copied pages point at the copies, not the originals. Throws if any of it
 * fails, after removing whatever was copied so far.
 */
export async function copySectionRows({ section, title, destNotebookId, sortOrder, userId }) {
  const { data: pages, error: readError } = await runSupabaseQueryWithRetry(() =>
    supabase
      .from('pages')
      .select('id, title, content, sort_order, is_tracker_page')
      .eq('section_id', section.id),
  )
  if (readError) throw readError

  const { data: copy, error: sectionError } = await supabase
    .from('sections')
    .insert({
      title,
      color: section.color,
      user_id: userId,
      notebook_id: destNotebookId,
      sort_order: sortOrder,
    })
    .select()
    .single()
  if (sectionError) throw sectionError

  const newIds = Object.fromEntries(pages.map((page) => [page.id, crypto.randomUUID()]))
  const newContents = remapCopiedContents(
    pages.map((page) => page.content),
    {
      pageIdMap: newIds,
      sectionId: { old: section.id, new: copy.id },
      notebookId: { old: section.notebook_id, new: destNotebookId },
    },
  )

  try {
    await insertPages(
      pages.map((page, index) => ({
        ...page,
        id: newIds[page.id],
        content: newContents[index],
        section_id: copy.id,
        user_id: userId,
      })),
    )
  } catch (error) {
    // Don't leave half a copy behind. Deleting the section deletes its pages.
    await supabase.from('sections').delete().eq('id', copy.id)
    throw error
  }
  return copy
}
