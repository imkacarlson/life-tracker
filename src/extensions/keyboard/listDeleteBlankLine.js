import { Extension } from '@tiptap/core'
import { buildDeleteBlankListLineTransaction } from '../../utils/deleteBlankListLine'

export const ListDeleteBlankLine = Extension.create({
  name: 'listDeleteBlankLine',
  // Must run before Tiptap's built-in list Delete handling.
  priority: 1000,
  addKeyboardShortcuts() {
    return {
      Delete: () => {
        const tr = buildDeleteBlankListLineTransaction(this.editor.state)
        if (!tr) return false
        this.editor.view.dispatch(tr)
        return true
      },
    }
  },
})
