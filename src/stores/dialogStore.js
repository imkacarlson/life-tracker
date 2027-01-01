import { create } from 'zustand'

// The question or message on screen, if any. <AppDialog /> shows it.
export const useDialogStore = create(() => ({ dialog: null }))

let nextId = 1

function openDialog(dialog) {
  // Only one at a time: a new one cancels whatever was open.
  answerDialog(null)
  return new Promise((resolve) => {
    useDialogStore.setState({ dialog: { ...dialog, id: nextId++, resolve } })
  })
}

/** Close the open dialog and hand the answer to whoever asked. */
export function answerDialog(answer) {
  const { dialog } = useDialogStore.getState()
  if (!dialog) return
  useDialogStore.setState({ dialog: null })
  dialog.resolve(answer)
}

/** Ask for a line of text. Gives back the trimmed text, or null if cancelled. */
export function askForText({ title, value = '', placeholder = '', confirmLabel, allowEmpty = false }) {
  return openDialog({ type: 'text', title, value, placeholder, confirmLabel, allowEmpty })
}

/** Ask a yes/no question. Gives back true or false. */
export async function askToConfirm({ title, message, confirmLabel, danger = false }) {
  return Boolean(await openDialog({ type: 'confirm', title, message, confirmLabel, danger }))
}

/** Say something that needs an OK. */
export function showAlert({ title, message }) {
  return openDialog({ type: 'alert', title, message })
}
