// Is the phone's on-screen keyboard open right now?
//
// Opening the keyboard shrinks the page (see the viewport meta tag in
// index.html), so we compare the current height with the tallest we have seen at
// this width. The address bar sliding away only changes the height a little,
// hence the threshold.

const KEYBOARD_HEIGHT_THRESHOLD = 150

/** Exported for tests; the app uses isKeyboardShown below. */
export function createKeyboardDetector(win) {
  let tallest = { width: 0, height: 0 }

  // viewport.height shrinks when you pinch-zoom the page; scale undoes that.
  const currentHeight = () => win.visualViewport.height * win.visualViewport.scale

  const noteSize = () => {
    const width = win.innerWidth
    const height = currentHeight()
    // A new width means the phone was turned, so start measuring again.
    if (width !== tallest.width || height > tallest.height) tallest = { width, height }
  }

  noteSize()
  win.visualViewport.addEventListener('resize', noteSize)

  return () => {
    noteSize()
    return tallest.height - currentHeight() > KEYBOARD_HEIGHT_THRESHOLD
  }
}

const detect =
  typeof window !== 'undefined' && window.visualViewport ? createKeyboardDetector(window) : null

export function isKeyboardShown() {
  return detect ? detect() : false
}
