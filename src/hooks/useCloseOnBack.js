import { useEffect, useRef } from 'react'

/**
 * Close a drawer or menu with Android's Back button or the Escape key.
 *
 * CloseWatcher is the browser feature for this: while one exists, Back and
 * Escape go to it instead of leaving the page. Browsers without it get Escape
 * only.
 */
export function useCloseOnBack(isOpen, onClose) {
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!isOpen) return undefined
    const close = () => onCloseRef.current()

    const watcher = typeof window.CloseWatcher === 'function' ? new window.CloseWatcher() : null
    if (watcher) watcher.onclose = close

    // The watcher never hears about Escape while you are typing in a page: the
    // editor marks the key as handled, so the browser does nothing more with it.
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && (!watcher || event.defaultPrevented)) close()
    }
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      watcher?.destroy()
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen])
}
