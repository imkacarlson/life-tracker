// Chrome can finish adjusting the viewport after the last resize notification.
// Take one more live measurement after the keyboard animation, even if the
// browser never sent a visualViewport event. Keep ordinary scrolling cheap.
const SETTLE_MS = 500

export function watchToolbarViewport(win, schedule) {
  const { document, visualViewport } = win
  let timer
  const recheck = () => {
    schedule()
    clearTimeout(timer)
    timer = setTimeout(schedule, SETTLE_MS)
  }
  const onVisible = () => {
    if (!document.hidden) recheck()
  }

  const listeners = [
    [visualViewport, 'scroll', schedule],
    [visualViewport, 'resize', recheck],
    [win, 'resize', recheck],
    [win, 'pageshow', recheck],
    [document, 'visibilitychange', onVisible],
    [document, 'focusin', recheck],
    [document, 'focusout', recheck],
  ]
  for (const [target, event, handler] of listeners) target.addEventListener(event, handler)
  recheck()

  return () => {
    clearTimeout(timer)
    for (const [target, event, handler] of listeners) target.removeEventListener(event, handler)
  }
}

// Capture geometry only, before tapping the flag moves focus and closes the keyboard.
export function readToolbarGeometry(win) {
  const { document, visualViewport } = win
  const toolbar = document.querySelector('.editor-panel .toolbar')
  if (!toolbar || !visualViewport) return null
  const { top, bottom } = toolbar.getBoundingClientRect()
  return {
    layout_height: document.documentElement.clientHeight,
    visible_height: visualViewport.height,
    visible_top: visualViewport.offsetTop,
    scale: visualViewport.scale,
    toolbar_top: top,
    toolbar_bottom: bottom,
  }
}
