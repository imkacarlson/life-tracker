import { create } from 'zustand'
import { describeError } from '../utils/plainErrors'

// The short message over the header, if any. <Notice /> shows it.
export const useNoticeStore = create(() => ({ notice: null }))

let nextId = 1

function setNotice(notice) {
  const id = nextId++
  useNoticeStore.setState({ notice: { ...notice, id } })
  return id
}

/** Say something worth reading. Gives back an id for hideNotice. */
export function showNotice(message) {
  return setNotice({ message, kind: 'notice' })
}

/** Say that something didn't work, e.g. showError("Couldn't rename the section", error). */
export function showError(what, error) {
  return showNotice(describeError(what, error))
}

/** Confirm something small, such as "Copied". It goes away quickly by itself. */
export function showDone(message) {
  return setNotice({ message, kind: 'done' })
}

/** Say that something is going on. It stays until you call hideNotice with the id. */
export function showProgress(message) {
  return setNotice({ message, kind: 'progress' })
}

/** Hide the message. With an id, only if that message is still the one showing. */
export function hideNotice(id = null) {
  const { notice } = useNoticeStore.getState()
  if (notice && (id === null || notice.id === id)) useNoticeStore.setState({ notice: null })
}
