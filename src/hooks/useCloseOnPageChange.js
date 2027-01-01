import { useEffect, useRef } from 'react'

/**
 * Close a menu or dialog when the browser's Back or Forward button changes the
 * page behind it. Otherwise "Delete this page?" would be left over another page.
 */
export function useCloseOnPageChange(onClose) {
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    const close = () => onCloseRef.current?.()
    window.addEventListener('popstate', close)
    return () => window.removeEventListener('popstate', close)
  }, [])
}
