import { readBlocks, UUID } from './blocks.ts'
import type { Node } from './blocks.ts'

type Operation = 'me' | 'list' | 'read' | 'search'
type Page = { id: string; title: string; updated_at: string; content: Node | null }
export type FetchPages = (hash: string, operation: Operation, pageId: string | null) =>
  Promise<{ status: number; pages?: Page[] }>

function json(body: unknown, status = 200) {
  const headers = new Headers({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' })
  if (status === 401) headers.set('WWW-Authenticate', 'Bearer')
  if (status === 405) headers.set('Allow', 'GET')
  if (status === 429) headers.set('Retry-After', '60')
  return Response.json(body, { status, headers })
}

function route(path: string): Operation | null {
  if (path === '/me') return 'me'
  if (path === '/pages') return 'list'
  if (path === '/search') return 'search'
  if (path.startsWith('/pages/') && UUID.test(path.slice(7))) return 'read'
  return null
}

async function digest(key: string) {
  const buffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
  return Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function handle(req: Request, fetchPages: FetchPages): Promise<Response> {
  if (req.method !== 'GET') return json({ error: 'read_only' }, 405)
  const auth = req.headers.get('authorization')
  const key = auth?.match(/^Bearer (ltr_[0-9a-f]{64})$/)?.[1]
  if (!key) return json({ error: 'unauthorized' }, 401)

  const url = new URL(req.url)
  const base = '/agent-reader/v1'
  const path = url.pathname.startsWith(base) ? url.pathname.slice(base.length) : ''
  const operation = route(path)
  if (!operation) return json({ error: 'not_found' }, 404)
  const id = operation === 'read' ? path.slice(7).toLowerCase() : null
  const query = url.searchParams.get('q')?.trim() ?? ''
  const params = [...url.searchParams.keys()]
  if (operation === 'search'
    ? params.length !== 1 || !query || query.length > 120
    : params.length !== 0) return json({ error: 'invalid_query' }, 400)

  try {
    const { status, pages } = await fetchPages(await digest(key), operation, id)
    if (status === 401) return json({ error: 'unauthorized' }, 401)
    if (status === 404) return json({ error: 'not_found' }, 404)
    if (status === 429) return json({ error: 'rate_limited' }, 429)
    if (status !== 200 || !Array.isArray(pages)) throw new Error()
    if (operation === 'me') return json({ access: 'read_only', scope: 'current_tracker_and_scratchpad' })
    if (pages.length !== (id ? 1 : 2)) throw new Error()
    const summary = ({ id, title, updated_at }: Page) => ({ id, title, updated_at })
    if (operation === 'list') return json({ pages: pages.map(summary) })
    const documents = pages.map(page => {
      if (!page.content || page.content.type !== 'doc' || (id && page.id !== id)) throw new Error()
      return { ...summary(page), blocks: readBlocks(page.content) }
    })
    if (operation === 'read') return json(documents[0])
    const needle = query.toLowerCase()
    return json({ pages: documents.map(page => ({
      ...page, blocks: page.blocks.filter(b => b.text.toLowerCase().includes(needle)),
    })) })
  } catch {
    // Don't echo upstream errors, document contents or credentials.
    return json({ error: 'unavailable' }, 503)
  }
}
