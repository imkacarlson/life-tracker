import Dialog from '../ui/Dialog'
import { getDestinationNotebooks } from '../../utils/copyMoveDestinations'

function CopyMoveModal({ modal, notebooks, onDestChange, onClose, onConfirm }) {
  if (!modal.open) return null

  const actionLabel = modal.action === 'copy' ? 'Copy' : 'Move'
  const destinations = getDestinationNotebooks(notebooks, modal.action, modal.section)

  return (
    <Dialog title={`${actionLabel} \u201c${modal.section.title}\u201d`} onClose={onClose}>
      {destinations.length === 0 ? (
        <p>There&rsquo;s no other notebook to move it to. Create one first.</p>
      ) : (
        <label className="label">
          To notebook
          <select value={modal.destId} onChange={(event) => onDestChange(event.target.value)}>
            <option value="">Choose a notebook</option>
            {destinations.map((notebook) => (
              <option key={notebook.id} value={notebook.id}>
                {notebook.title}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="dialog-actions">
        <button type="button" className="ghost" onClick={onClose}>
          Cancel
        </button>
        <button type="button" onClick={onConfirm} disabled={!modal.destId}>
          {actionLabel}
        </button>
      </div>
    </Dialog>
  )
}

export default CopyMoveModal
