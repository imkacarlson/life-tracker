import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { handle } from './handler.ts'
import type { FetchPages } from './handler.ts'

const key = 'ltr_' + 'a'.repeat(64)
const bearer = 'Bearer ' + key
const hash = createHash('sha256').update(key).digest('hex')
const tracker = '10000000-0000-4000-8000-000000000001'
const scratch = '10000000-0000-4000-8000-000000000002'
const blocked = '10000000-0000-4000-8000-000000000003'
const block = '20000000-0000-4000-8000-000000000001'
const sample = (id: string, title: string) => ({
  id, title, updated_at: '2026-12-01T00:00:00Z', internal: 'private metadata',
  content: { type: 'doc', content: [
    { type: 'image', attrs: { src: 'private image' } },
    { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [
      { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [
        { type: 'paragraph', attrs: { id: block }, content: [
          { type: 'text', text: 'Schedule ', marks: [{ type: 'strike' }] },
          { type: 'text', text: '12/15', marks: [{ type: 'highlight' }, { type: 'strike' }] },
        ] },
      ] }] },
    ] }] }] },
    { type: 'paragraph', content: [
      { type: 'text', text: 'Open ', marks: [{ type: 'link', attrs: { href: 'https://private' } }] },
      { type: 'text', text: '[1]', marks: [{ type: 'link', attrs: { href: '#pg=' + tracker + '&block=' + block } }] },
    ] },
  ] },
})
const pages = [sample(tracker, 'Tracker'), sample(scratch, 'Scratchpad')]
// Simulate only the RPC contract. The real grant checks are in the SQL test.
const fetchPages: FetchPages = async (digest, op, id) => {
  if (digest !== hash) return { status: 401 }
  if (op === 'me') return { status: 200, pages: [] }
  if (id === blocked) return { status: 404 }
  return { status: 200, pages: pages.filter(p => !id || p.id === id) }
}
const request = (path: string, auth = bearer, method = 'GET') =>
  new Request('https://example.org/agent-reader/v1' + path, {
    method, headers: auth ? { Authorization: auth } : {},
  })

describe('agent reader', () => {
  it('lists matching page locations, reads a page and paginates search across notebooks', async () => {
    const page = {...sample(blocked,'Archive'),section_title:'Notes',notebook_title:'Book'}
    const rpc = vi.fn(async () => ({status:200, scope:'all_pages',access:'page_write',
      pages:[page],next_offset:20}))
    expect(await (await handle(request('/me'),rpc)).json()).toEqual({scope:'all_pages',access:'page_write'})
    const list = await (await handle(request('/pages?q=arch&offset=10'),rpc)).json()
    expect(rpc).toHaveBeenCalledWith(hash,'list',null,{query:'arch',offset:10})
    expect(list.pages[0]).toMatchObject({section_title:'Notes',notebook_title:'Book',title:'Archive'})
    expect(list.pages[0].content).toBeUndefined()
    const found = await (await handle(request('/search?q=schedule%2012&offset=10'),rpc)).json()
    expect(found.next_offset).toBe(20)
    expect(found.pages[0].blocks).toHaveLength(1)
    expect((await (await handle(request('/pages/'+blocked),rpc)).json()).blocks).toHaveLength(2)
    expect(await (await handle(request('/pages'),async()=>({status:200,scope:'all_pages',pages:[]}))).json())
      .toEqual({pages:[],next_offset:null})
  })
  it('passes only the key digest and verifies access without revealing identity', async () => {
    const rpc = vi.fn(fetchPages)
    const res = await handle(request('/me'), rpc)
    expect(rpc).toHaveBeenCalledWith(hash, 'me', null)
    expect(await res.json()).toEqual({ access: 'read_only', scope: 'current_tracker_and_scratchpad' })
    expect(res.headers.get('cache-control')).toContain('no-store')
  })
  it.each(['', 'Bearer unrelated', key, bearer + ',other', 'Basic ' + key])('rejects malformed credentials %#', async auth => {
    const rpc = vi.fn(fetchPages)
    expect((await handle(request('/pages', auth), rpc)).status).toBe(401)
    expect(rpc).not.toHaveBeenCalled()
  })
  it.each(['POST','PUT','PATCH','DELETE','HEAD','OPTIONS'])('rejects %s before database access', async method => {
    const rpc = vi.fn(fetchPages)
    expect((await handle(request('/pages', bearer, method), rpc)).status).toBe(405)
    expect(rpc).not.toHaveBeenCalled()
  })
  it.each(['/pages?offset=-1','/pages?offset=1&offset=2','/me?offset=0','/pages?q=','/search?q=a&offset=1.2',
    '/pages?owner=x', '/pages?key=x', '/search', '/search?q=a&q=b', '/search?q=+',
    '/search?q=' + 'x'.repeat(121), '/search?q=a&page=other'])('rejects invalid queries %#', async path => {
    expect((await handle(request(path), fetchPages)).status).toBe(400)
  })
  it.each(['/recordings', '/pages/123', '/pages/' + blocked, '/pages/' + scratch + '/content'])('returns 404 for %s', async path => {
    expect((await handle(request(path), fetchPages)).status).toBe(404)
  })
  it('does not return page contents when listing', async () => {
    const res = await handle(request('/pages'), fetchPages)
    expect(await res.json()).toEqual({ pages: pages.map(({ id, title, updated_at }) => ({ id, title, updated_at })) })
  })
  it('keeps nested task semantics and anchor references without forwarding hidden attributes', async () => {
    const res = await handle(request('/pages/' + scratch), fetchPages)
    const body = await res.json()
    expect(body.id).toBe(scratch)
    expect(body.blocks).toEqual([
      { id: block, type: 'paragraph', depth: 1, checked: true, text: 'Schedule 12/15', crossed_off: true, highlights: ['12/15'] },
      { id: null, type: 'paragraph', depth: 0, text: 'Open [1]', crossed_off: false, references: [block] },
    ])
    expect(JSON.stringify(body)).not.toContain('private')
  })
  it('searches visible text with literal matching across both documents', async () => {
    const res = await handle(request('/search?q=SCHEDULE'), fetchPages)
    const result = await res.json()
    expect(result.pages.map(p => p.blocks.length)).toEqual([1, 1])
    const miss = await handle(request('/search?q=.*'), fetchPages)
    expect((await miss.json()).pages.map(p => p.blocks.length)).toEqual([0, 0])
  })
  it('fails closed on unknown keys, throttling, wrong page and upstream errors', async () => {
    expect((await handle(request('/me', bearer.replace('aa', 'bb')), fetchPages)).status).toBe(401)
    const limited = await handle(request('/me'), async () => ({ status: 429 }))
    expect(limited.status).toBe(429)
    expect(limited.headers.get('retry-after')).toBe('60')
    const wrong = await handle(request('/pages/' + scratch), async () => ({ status: 200, pages: [pages[0]] }))
    expect(wrong.status).toBe(503)
    const res = await handle(request('/pages'), async () => { throw new Error(key) })
    expect(res.status).toBe(503)
    expect(await res.text()).not.toContain(key)
  })
})
