// Runs inside Chrome. Measure the painted table, including saved column widths
// that can overflow the editor's normal reading column.
export function previewCrop({ ids, context, padding, strict, caption }) {
  const root = document.querySelector('.render-root')
  let right = root.clientWidth
  let top = Infinity
  let bottom = 0
  for (const id of ids) {
    const target = document.getElementById(id)
    if (!target?.offsetHeight) {
      if (strict) return null
      continue
    }
    const rect = target.getBoundingClientRect()
    top = Math.min(top, rect.top)
    bottom = Math.max(bottom, rect.bottom)
    const table = target.closest('table')
    right = Math.max(right, rect.right + padding, (table?.getBoundingClientRect().right ?? 0) + padding)
  }
  if (!Number.isFinite(top)) return null
  top = Math.max(0, Math.floor(top - context))
  bottom = Math.min(root.scrollHeight, Math.ceil(bottom + context))

  // Snap to line boundaries so the crop doesn't slice through nearby text.
  const range = document.createRange()
  for (const line of root.querySelectorAll('p,h1,h2,h3,h4,h5,h6')) {
    const box = line.getBoundingClientRect()
    if (box.bottom < top || box.top > bottom || (box.top >= top && box.bottom <= bottom)) continue
    range.selectNodeContents(line)
    for (const r of range.getClientRects()) {
      if (r.top < top && r.bottom > top) top = Math.floor(r.top)
      if (r.top < bottom && r.bottom > bottom) bottom = Math.ceil(r.bottom)
    }
  }
  const width = Math.ceil(right)
  let height = bottom - top
  if (caption) {
    // Telegram delivers a separate caption. Keep it attached to Muse's PNG
    // without changing the tracker layout or trusting tracker text as HTML.
    const header = document.createElement('div')
    header.textContent = caption
    Object.assign(header.style, {
      width: width + 'px', boxSizing: 'border-box', padding: '14px ' + padding + 'px',
      whiteSpace: 'pre-line', overflowWrap: 'anywhere', font: '700 16px/1.4 var(--font-body)',
      background: 'var(--bg)', position: 'relative', zIndex: '1',
    })
    document.body.prepend(header)
    header.style.top = top + 'px'
    height += header.getBoundingClientRect().height
  }
  return { x: 0, y: top, width, height: Math.ceil(height) }
}
