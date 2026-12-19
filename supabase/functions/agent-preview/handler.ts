import { readerHash, UUID } from '../_shared/agentAccess.ts'
import type { FetchPages, Node } from '../_shared/agentAccess.ts'
import { parseChanges, propose, InvalidChange } from './changes.ts'
import { summarize, forScreenshot, previewCaption } from './excerpt.ts'

type Dependencies = {
  record: (hash: string, page: string, receipt: string, expires: number,
    save?: { version: string; original: Node; proposed: Node }) =>
    Promise<{ status: number; updated_at?: string }>
  fetchPages: FetchPages
  render: (doc: Node, blockIds: string[], caption: string) => Promise<ArrayBuffer>
  secret: string
  now?: () => number
}

const ttl = 15 * 60 * 1000
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
const fail = (status: number, error: string) => Response.json({ error }, { status, headers })

// Bind the exact before/after documents, reader and ordered edits to the receipt.
async function receipt(secret: string, scope: unknown[]) {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(JSON.stringify(scope)))
  return Array.from(new Uint8Array(signature), n => n.toString(16).padStart(2,'0')).join('')
}

async function readBody(req: Request) {
  const reader = req.body?.getReader()
  if (!reader) throw new Error()
  const bytes = new Uint8Array(16384)
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (size + value.length > bytes.length) {
      await reader.cancel()
      throw new Error()
    }
    bytes.set(value, size)
    size += value.length
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size)))
}

export async function handlePreview(req: Request, deps: Dependencies) {
  const url = new URL(req.url)
  const png = url.pathname === '/agent-preview/v1/preview.png'
  const commit = url.pathname === '/agent-preview/v1/commit'
  if (!png && !commit && url.pathname !== '/agent-preview/v1/preview') return fail(404,'not_found')
  if (req.method !== 'POST') return fail(405,'post_only')
  const hash = await readerHash(req)
  if (!hash) return fail(401,'unauthorized')
  if (url.search || req.headers.get('content-type')?.split(';')[0] !== 'application/json') return fail(400,'json_only')
  if (deps.secret.length < 32) return fail(503,'unavailable')
  const input = await readBody(req).catch(() => null)
  if (commit && input?.approved !== true) return fail(400,'approval_required')
  const allowed = ['page_id','updated_at','changes', ...(png || commit ? ['expires_at','preview_id'] : []),
    ...(commit ? ['approved'] : [])]
  if (!input || Object.keys(input).some(k => !allowed.includes(k)) ||
    typeof input.page_id !== 'string' || !UUID.test(input.page_id) ||
    typeof input.updated_at !== 'string' || !input.updated_at) return fail(400,'invalid_request')
  const now = deps.now ?? Date.now
  try {
    const changes = parseChanges(input.changes)
    const expires = png || commit ? input.expires_at : now() + ttl
    if (!Number.isSafeInteger(expires) || expires <= now() || expires > now()+ttl) return fail(410,'expired')
    const { status, pages } = await deps.fetchPages(hash, 'read', input.page_id)
    if ([401,404,429].includes(status)) return fail(status,'access_denied')
    const page = pages?.[0]
    if (status !== 200 || pages?.length !== 1 || page?.id !== input.page_id || page?.content?.type !== 'doc') {
      return fail(503,'unavailable')
    }
    if (page.updated_at !== input.updated_at) return fail(409,'refresh_page')
    const proposed = propose(page.content, changes)
    const inserted = new Set(changes.filter(c => c.action === 'insert').map(c => c.id))
    const entries = summarize(page.content, proposed, changes.map(c => c.id), inserted)
    const actions = changes.map(c => Object.entries(c).sort(([a],[b]) => a.localeCompare(b)))
    const location = [page.notebook_id, page.notebook_title, page.section_id, page.section_title, page.title]
    const id = await receipt(deps.secret, [hash, page.id, location, page.updated_at, expires, actions, page.content, proposed, entries])
    if (!png && !commit) return Response.json({ preview_id: id, expires_at: expires, entries }, { headers })
    if (input.preview_id !== id) return fail(409,'preview_mismatch')
    if (expires <= now()) return fail(410,'expired')
    if (commit) {
      const result = await deps.record(hash, page.id, id, expires, {
        version: page.updated_at, original: page.content, proposed,
      })
      if (result.status === 200 && result.updated_at) {
        return Response.json({ saved: true, updated_at: result.updated_at }, { headers })
      }
      if (result.status === 409) return fail(409,'fresh_preview_required')
      if (result.status === 410) return fail(410,'expired')
      if ([401,403,422].includes(result.status)) return fail(result.status,'save_denied')
      return fail(503,'unavailable')
    }
    const ids = entries.map(entry => entry.id)
    const bytes = await deps.render(forScreenshot(proposed), ids, previewCaption(proposed, ids, page.title))
    if (expires <= now()) return fail(410,'expired')
    if (!bytes.byteLength) return fail(503,'unavailable')
    const result = await deps.record(hash, page.id, id, expires)
    if (result.status !== 200) return fail(result.status === 410 ? 410 : 503,'preview_unavailable')
    return new Response(bytes, { headers: { ...headers, 'Content-Type': 'image/png' } })
  } catch (err) {
    if (err instanceof InvalidChange) return fail(422, err.message)
    return fail(503,'unavailable')
  }
}
