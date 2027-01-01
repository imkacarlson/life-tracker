import { useEffect } from 'react'
import { hideNotice, useNoticeStore } from '../../stores/noticeStore'

// A 'progress' message isn't here: it stays until the work is finished.
const HIDE_AFTER_MS = { notice: 8000, done: 2500 }

/** The short message over the header. Show one with stores/noticeStore.js. */
function Notice() {
  const notice = useNoticeStore((state) => state.notice)

  useEffect(() => {
    const delay = HIDE_AFTER_MS[notice?.kind]
    if (!delay) return undefined
    const timer = setTimeout(() => hideNotice(notice.id), delay)
    return () => clearTimeout(timer)
  }, [notice])

  if (!notice) return null
  const needsReading = notice.kind === 'notice'
  return (
    <div
      className={`notice ${needsReading ? '' : 'notice-brief'}`}
      role={needsReading ? 'alert' : 'status'}
    >
      <span>{notice.message}</span>
      {needsReading ? (
        <button type="button" className="ghost" onClick={() => hideNotice(notice.id)}>
          Dismiss
        </button>
      ) : null}
    </div>
  )
}

export default Notice
