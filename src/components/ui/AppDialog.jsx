import { useState } from 'react'
import { answerDialog, useDialogStore } from '../../stores/dialogStore'
import Dialog from './Dialog'

/** Shows whatever askForText, askToConfirm or showAlert has open. */
function AppDialog() {
  const dialog = useDialogStore((state) => state.dialog)
  if (!dialog) return null
  return (
    // The key gives each question a fresh box, so old typing never carries over.
    <Dialog key={dialog.id} title={dialog.title} onClose={() => answerDialog(null)}>
      {dialog.type === 'text' ? <TextQuestion dialog={dialog} /> : <Question dialog={dialog} />}
    </Dialog>
  )
}

function TextQuestion({ dialog }) {
  const [text, setText] = useState(dialog.value)
  const answer = text.trim()

  const handleSubmit = (event) => {
    event.preventDefault()
    if (answer || dialog.allowEmpty) answerDialog(answer)
  }

  return (
    <form onSubmit={handleSubmit}>
      <input
        type="text"
        aria-label={dialog.title}
        value={text}
        placeholder={dialog.placeholder}
        onChange={(event) => setText(event.target.value)}
        onFocus={(event) => event.target.select()}
        autoFocus
      />
      <div className="dialog-actions">
        <button type="button" className="ghost" onClick={() => answerDialog(null)}>
          Cancel
        </button>
        <button type="submit" disabled={!answer && !dialog.allowEmpty}>
          {dialog.confirmLabel ?? 'Save'}
        </button>
      </div>
    </form>
  )
}

function Question({ dialog }) {
  return (
    <>
      <p className="dialog-message">{dialog.message}</p>
      <div className="dialog-actions">
        {dialog.type === 'confirm' ? (
          <button type="button" className="ghost" onClick={() => answerDialog(null)}>
            Cancel
          </button>
        ) : null}
        <button
          type="button"
          className={dialog.danger ? 'danger' : ''}
          onClick={() => answerDialog(true)}
        >
          {dialog.confirmLabel ?? 'OK'}
        </button>
      </div>
    </>
  )
}

export default AppDialog
