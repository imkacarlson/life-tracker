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
    // A neighboring row can be an entirely different tracker section.
    const cell = caption && target.closest('td,th')?.getBoundingClientRect()
    top = Math.min(top, Math.max(rect.top - context, cell ? cell.top - 1 : 0))
    bottom = Math.max(bottom, Math.min(rect.bottom + context, cell ? cell.bottom + 1 : Infinity))
    const table = target.closest('table')
    right = Math.max(right, rect.right + padding, (table?.getBoundingClientRect().right ?? 0) + padding)
  }
  if (!Number.isFinite(top)) return null
  top = Math.max(0, Math.floor(top))
  bottom = Math.min(root.scrollHeight, Math.ceil(bottom))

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
    // The serverless font subset lacks the right-arrow glyph.
    for (const part of caption.split(/(→)/)) {
      if (part !== '→') {
        header.append(part)
        continue
      }
      const ns = 'http://www.w3.org/2000/svg'
      const arrow = document.createElementNS(ns, 'svg')
      arrow.setAttribute('width', '16')
      arrow.setAttribute('height', '12')
      const path = document.createElementNS(ns, 'path')
      path.setAttribute('d', 'M1 6H15 M10 1L15 6L10 11')
      path.setAttribute('fill', 'none')
      path.setAttribute('stroke', 'currentColor')
      path.setAttribute('stroke-width', '1.5')
      arrow.append(path)
      header.append(arrow)
    }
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
