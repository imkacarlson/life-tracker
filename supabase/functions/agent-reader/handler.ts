import { readBlocks, UUID } from './blocks.ts'

import { readerHash } from '../_shared/agentAccess.ts'
import type { FetchPages, Page, Operation } from '../_shared/agentAccess.ts'
export type { FetchPages }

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

export async function handle(req: Request, fetchPages: FetchPages): Promise<Response> {
  if (req.method !== 'GET') return json({ error: 'read_only' }, 405)
  const hash = await readerHash(req)
  if (!hash) return json({ error: 'unauthorized' }, 401)

  const url = new URL(req.url)
  const base = '/agent-reader/v1'
  const path = url.pathname.startsWith(base) ? url.pathname.slice(base.length) : ''
  const operation = route(path)
  if (!operation) return json({ error: 'not_found' }, 404)
  const id = operation === 'read' ? path.slice(7).toLowerCase() : null
  const query = url.searchParams.get('q')?.trim() ?? ''
  const params = [...url.searchParams.keys()]
  const listing = operation === 'list' || operation === 'search'
  const offset = url.searchParams.get('offset') ?? '0'
  if (new Set(params).size !== params.length || params.some(p => !listing || !['q','offset'].includes(p)) ||
      !/^(0|[1-9]\d{0,8})$/.test(offset) || query.length > 120 || query.includes('\0') ||
      (!query && (operation === 'search' || params.includes('q')))) return json({ error: 'invalid_query' }, 400)

  try {
    const result = listing
      ? await fetchPages(hash, operation, id, { query: query || null, offset: Number(offset) })
      : await fetchPages(hash, operation, id)
    const { status, pages } = result
    if (status === 401) return json({ error: 'unauthorized' }, 401)
    if (status === 404) return json({ error: 'not_found' }, 404)
    if (status === 429) return json({ error: 'rate_limited' }, 429)
    if (status !== 200 || !Array.isArray(pages)) throw new Error()
    const all = result.scope === 'all_pages'
    if (operation === 'me') return json({ access: result.access ?? 'read_only',
      scope: all ? 'all_pages' : 'current_tracker_and_scratchpad' })
    if (id ? pages.length !== 1 : !all && pages.length !== 2) throw new Error()
    const summary = ({ id, title, updated_at, notebook_id, notebook_title, section_id, section_title,
      is_tracker_page }: Page) => ({ id, title, updated_at, notebook_id, notebook_title, section_id,
        section_title, is_tracker_page })
    const pagination = all ? { next_offset: result.next_offset ?? null } : {}
    const needle = query.toLowerCase()
    if (operation === 'list') {
      const matches = all ? pages : pages.filter(p => p.title.toLowerCase().includes(needle)).slice(Number(offset))
      return json({ pages: matches.map(summary), ...pagination })
    }
    const documents = pages.map(page => {
      if (!page.content || page.content.type !== 'doc' || (id && page.id !== id)) throw new Error()
      return { ...summary(page), blocks: readBlocks(page.content) }
    })
    if (operation === 'read') return json(documents[0])
    return json({ ...pagination, pages: documents.slice(all ? 0 : Number(offset)).map(page => ({
      ...page, blocks: page.blocks.filter(b => b.text.toLowerCase().includes(needle)),
    })) })
  } catch {
    // Don't echo upstream errors, document contents or credentials.
    return json({ error: 'unavailable' }, 503)
  }
}
