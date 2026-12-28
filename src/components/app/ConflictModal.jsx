function ConflictModal({ conflict, onUseServer, onUseDraft }) {
  if (!conflict) return null

  return (
    <div className="ai-insert-modal-backdrop">
      <div className="ai-insert-modal conflict-modal">
        <h3>Draft conflict detected</h3>
        <p className="subtle">
          This device and the server have different edits. Choose which version to keep.
        </p>
        <div className="conflict-timestamps">
          <p>Server page updated: {new Date(conflict.serverUpdatedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'long' })}</p>
          <p>Edited on this device: {new Date(conflict.draftTs).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'long' })}</p>
        </div>
        <div className="ai-insert-actions">
          <button type="button" className="ghost" onClick={onUseDraft}>
            Use local version
          </button>
          <button type="button" onClick={onUseServer}>
            Use server version
          </button>
        </div>
      </div>
    </div>
  )
}

export default ConflictModal
