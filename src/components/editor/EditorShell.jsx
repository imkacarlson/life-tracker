import { forwardRef } from 'react'
import { EditorContent } from '@tiptap/react'
import EditorSkeleton from './EditorSkeleton'

// Pick the empty-state message + action that matches where the user actually
// is, so a blank editor never leaves them guessing what to do next.
function ContextualEmpty({ emptyState }) {
  const kind = emptyState?.kind ?? 'none'

  if (kind === 'error') {
    return (
      <div className="editor-empty" role="alert">
        <p>This page couldn&rsquo;t be loaded. Check your connection.</p>
        <button type="button" className="secondary" onClick={emptyState.onRetry}>
          Try again
        </button>
      </div>
    )
  }

  if (kind === 'section') {
    return (
      <div className="editor-empty">
        <p>This section is empty.</p>
        {emptyState?.onCreatePage ? (
          <button type="button" className="secondary" onClick={emptyState.onCreatePage}>
            Create your first page
          </button>
        ) : null}
      </div>
    )
  }

  if (kind === 'notebook') {
    return (
      <div className="editor-empty">
        <p>This notebook has no sections yet.</p>
        {emptyState?.onCreateSection ? (
          <button type="button" className="secondary" onClick={emptyState.onCreateSection}>
            Create a section
          </button>
        ) : null}
      </div>
    )
  }

  return (
    <div className="editor-empty">
      <p>Pick a page, or create a new one, to start writing.</p>
    </div>
  )
}

const EditorShell = forwardRef(function EditorShell(
  { hasEditorTarget, showSkeleton, editor, emptyState },
  ref,
) {
  let content = <ContextualEmpty emptyState={emptyState} />
  if (hasEditorTarget) {
    content = showSkeleton ? <EditorSkeleton /> : <EditorContent editor={editor} />
  }
  return (
    <div className="editor-shell" ref={ref}>
      {content}
    </div>
  )
})

export default EditorShell
