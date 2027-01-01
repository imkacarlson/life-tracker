import { supabase } from '../lib/supabase'
import { showError } from '../stores/noticeStore'

/** Save new positions for rows of 'notebooks', 'sections' or 'pages'. */
export async function saveOrder(table, items) {
  const results = await Promise.all(
    items.map((item) =>
      supabase.from(table).update({ sort_order: item.sort_order }).eq('id', item.id),
    ),
  )
  const error = results.find((result) => result.error)?.error
  if (error) showError('Couldn\u2019t save the new order', error)
}
