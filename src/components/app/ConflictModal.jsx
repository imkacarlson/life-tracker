import Dialog from '../ui/Dialog'

const formatTime = (time) =>
  new Date(time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/** Two devices changed the same page. This must be answered, so it has no close. */
function ConflictModal({ conflict, onUseServer, onUseDraft }) {
  if (!conflict) return null

  return (
    <Dialog title="Two versions of this page">
      <p className="dialog-message">
        This page was changed here and somewhere else. Which version do you want to keep?
      </p>
      <div className="conflict-choices">
        <button type="button" className="ghost" onClick={onUseDraft}>
          <strong>Keep this device&rsquo;s version</strong>
          <span>Edited {formatTime(conflict.draftTs)}</span>
        </button>
        <button type="button" className="ghost" onClick={onUseServer}>
          <strong>Keep the other version</strong>
          <span>Saved {formatTime(conflict.serverUpdatedAt)}</span>
        </button>
      </div>
    </Dialog>
  )
}

export default ConflictModal
