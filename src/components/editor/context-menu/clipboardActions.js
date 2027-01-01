import { showNotice } from '../../../stores/noticeStore'
import { getMountedEditorView } from '../../../utils/editorView'

// The browser's own cut and copy, so the result is the same as with Ctrl+X and
// Ctrl+C. There is no newer way to start those from a button.
const runBrowserCommand = (editor, command) => {
  const view = getMountedEditorView(editor)
  if (!view) return
  view.focus()
  document.execCommand(command)
}

export const cutSelection = (editor) => runBrowserCommand(editor, 'cut')
export const copySelection = (editor) => runBrowserCommand(editor, 'copy')

const readClipboard = async () => {
  const contents = { html: '', text: '', image: null }
  for (const item of await navigator.clipboard.read()) {
    const readText = async (type) =>
      item.types.includes(type) ? (await item.getType(type)).text() : ''
    contents.html ||= await readText('text/html')
    contents.text ||= await readText('text/plain')
    const imageType = item.types.find((type) => type.startsWith('image/'))
    if (imageType) {
      contents.image = new File([await item.getType(imageType)], 'pasted image.png', {
        type: imageType,
      })
    }
  }
  return contents
}

/** Paste at the cursor. The browser asks for permission the first time. */
export async function pasteClipboard(editor, onImage) {
  let contents
  try {
    contents = await readClipboard()
  } catch {
    showNotice('Your browser didn’t allow that. Press Ctrl+V to paste instead.')
    return
  }
  const view = getMountedEditorView(editor)
  if (!view) return
  view.focus()
  if (contents.html) view.pasteHTML(contents.html)
  else if (contents.text) view.pasteText(contents.text)
  else if (contents.image) onImage(contents.image)
}
