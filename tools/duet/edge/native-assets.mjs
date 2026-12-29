import { check, validText, walk } from './native-model.mjs'

export function webLink(url) {
  check(validText(url) && url.length <= 2048, 'invalid_url')
  const parsed = new URL(url)
  check(parsed.protocol === 'https:' && !parsed.username && !parsed.password, 'https_required')
  return parsed.href
}

// Only PNG bytes supplied by the builder in this draft can be previewed.
// Existing attachments stay opaque, including on pages containing new images.
export function pngBytes(base64) {
  check(typeof base64 === 'string' && base64.length <= 60000 && base64.startsWith('iVBORw0KGgo'), 'invalid_png')
  const bytes = Uint8Array.from(atob(base64), x => x.charCodeAt(0))
  const header = new DataView(bytes.buffer)
  check(bytes.length >= 45 && header.getUint32(12) === 0x49484452 &&
    header.getUint32(16) > 0 && header.getUint32(20) > 0 &&
    header.getUint32(16) <= 2048 && header.getUint32(20) <= 2048, 'invalid_png')
  return bytes
}

export function prepareAssets(ops, page, caps) {
  page.assets ??= {}
  page.urls ??= []
  const images = new Map()
  for (const op of ops) {
    if (op.op === 'image') {
      check(caps.add_media && caps.owner, 'media_disabled', 403)
      pngBytes(op.png)
      const path = caps.owner + '/' + crypto.randomUUID() + '.png'
      page.assets[path] = op.png
      images.set(op, { type: 'image', attrs: { storagePath: path, alt: 'PNG' } })
    }
    if (op.op === 'webLink') {
      check(caps.add_web_links, 'web_links_disabled', 403)
      op.url = webLink(op.url)
      page.urls.push(op.url)
    }
  }
  return images
}

export function previewImages(node, assets) {
  if (node.type === 'image' && Object.hasOwn(assets, node.attrs?.storagePath)) {
    return { type: 'image', attrs: { src: 'data:image/png;base64,' + assets[node.attrs.storagePath] } }
  }
  if (node.type === 'image') return { type: 'paragraph', content: [{ type: 'text', text: '[image]' }] }
  const copy = { ...node }
  if (node.content) copy.content = node.content.map(child => previewImages(child, assets))
  if (node.marks) copy.marks = node.marks.map(m => m.type === 'link' ? { type: 'link', attrs: { href: '#' } } : m)
  return copy
}

export async function uploadAssets(draft, upload) {
  if (!draft.payload.media) return
  check(draft.ready, 'incomplete_review', 409)
  for (const p of draft.payload.pages) {
    const paths = new Set()
    walk(p.content, n => { if (n.type === 'image') paths.add(n.attrs.storagePath) })
    for (const [path, b64] of Object.entries(p.assets ?? {})) {
      check(path.startsWith(draft.owner + '/') && paths.has(path), 'unknown_asset')
      await upload(path, pngBytes(b64))
    }
  }
}
