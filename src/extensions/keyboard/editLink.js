import { askForText } from '../../stores/dialogStore'
import { toLinkHref } from '../../utils/linkInput'

/** Add, change or remove a link. Used by the toolbar button and Ctrl+K. */
export async function editLink(editor) {
  const current = editor.getAttributes('link').href ?? ''
  const typed = await askForText({
    title: current ? 'Edit link' : 'Add link',
    value: current,
    placeholder: 'example.com',
    confirmLabel: current ? 'Save' : 'Add',
    // Clearing the box removes the link that is there.
    allowEmpty: Boolean(current),
  })
  if (typed === null || editor.isDestroyed) return

  const href = toLinkHref(typed)
  if (!href) {
    editor.chain().focus().extendMarkRange('link').unsetLink().run()
  } else if (!current && editor.state.selection.empty) {
    // Nothing is selected, so there is no text to turn into a link. Add some.
    editor
      .chain()
      .focus()
      .insertContent({ type: 'text', text: typed, marks: [{ type: 'link', attrs: { href } }] })
      .run()
  } else {
    editor.chain().focus().extendMarkRange('link').setLink({ href }).run()
  }
}
