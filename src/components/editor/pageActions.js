import { serializeDocForExport } from '../../lib/serializeDocForExport'
import { copyText } from '../../utils/copyText'
import { buildHash } from '../../utils/navigationHelpers'

// The paragraph or heading the cursor is in, or else the list or table.
const getActiveBlockId = (editor) => {
  const { $from } = editor.state.selection
  let fallbackId = null
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth)
    const id = node.attrs.id
    if (!id) continue
    if (node.type.name === 'paragraph' || node.type.name === 'heading') return id
    fallbackId ||= id
  }
  return fallbackId
}

const getTrackerLabel = (isTracker, isSaving) => {
  if (isTracker) return 'This page is the tracker page'
  return isSaving ? 'Setting tracker page…' : 'Set this page as tracker'
}

/** The actions in both the toolbar's "…" menu and the right-click menu. */
export function buildPageActions({
  editor,
  title,
  notebookId,
  sectionId,
  pageId,
  isTracker,
  isTrackerSaving,
  onSetTracker,
}) {
  const copyPageText = {
    label: 'Copy page text',
    action: () =>
      copyText(
        serializeDocForExport(editor.getJSON(), title?.trim() || 'Untitled'),
        'Page text copied',
      ),
    disabled: !editor,
  }
  // The Daily Template is not a page, so there is nothing to link to.
  if (!pageId) return [copyPageText]

  return [
    {
      label: 'Copy link to paragraph',
      action: () => {
        const blockId = getActiveBlockId(editor)
        copyText(buildHash({ notebookId, sectionId, pageId, blockId }), 'Link copied')
      },
      disabled: !editor,
    },
    copyPageText,
    {
      label: getTrackerLabel(isTracker, isTrackerSaving),
      action: () => onSetTracker(pageId),
      disabled: isTracker || isTrackerSaving || !onSetTracker,
    },
  ]
}
