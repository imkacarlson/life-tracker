// Lines of varying width, so the placeholder reads as "content loading" rather
// than an empty white panel. They fade in after a short pause (editor.css), so a
// page that loads quickly never shows them.
const LINE_WIDTHS = ['62%', '90%', '78%', '40%', '84%', '55%']

export default function EditorSkeleton() {
  return (
    <div className="editor-skeleton" role="status" aria-label="Loading content">
      {LINE_WIDTHS.map((width) => (
        <span key={width} className="editor-skeleton__line" style={{ width }} />
      ))}
    </div>
  )
}
