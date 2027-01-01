import { showDone, showNotice } from '../stores/noticeStore'

/** Copy text to the clipboard and say so, e.g. copyText(url, 'Link copied'). */
export async function copyText(text, doneMessage = 'Copied') {
  try {
    await navigator.clipboard.writeText(text)
    showDone(doneMessage)
  } catch {
    showNotice('Your browser wouldn\u2019t allow copying. Try again.')
  }
}
