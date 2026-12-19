import { describe, it, expect, vi } from 'vitest'
import { getSchema } from '@tiptap/core'
import { renderExtensions } from '../../../api/_lib/renderExtensions.js'
import { parseChanges, propose } from './changes.ts'
import { handlePreview } from './handler.ts'
import { forScreenshot, previewCaption } from './excerpt.ts'
import { signingSecret } from './signing.ts'
import type { Node } from '../_shared/agentAccess.ts'

const id = (n: number) => '10000000-0000-4000-8000-00000000000' + n
const text = (text: string) => ({ type: 'text', text })
const item = (n: number, label: string, nested: Node[] = []) => ({
  type: 'listItem', content: [
    { type: 'paragraph', attrs: { id: id(n) }, content: [text(label)] },
    ...nested,
  ],
})
const list = (...content: Node[]) => ({ type: 'bulletList', content })
const doc: Node = { type: 'doc', content: [list(
  item(1,'Plan trip', [list(item(2,'Book hotel'))]), item(3,'Buy snacks'), item(4,'Check train'),
)] }
const move = { action: 'move', id: id(1), anchor: id(3), position: 'after' }
const strike = { action: 'strike', id: id(1), enabled: true }
const edit = { action: 'replace', id: id(1), find: 'trip', replacement: 'vacation' }
const schema = getSchema(renderExtensions)
const insert = { action:'insert', id:'10000000-0000-4000-8000-000000000090', position:'end', text:'Example' }
const apply = (changes: unknown, source = doc) => propose(source, parseChanges(changes))

describe('proposals', () => {
  it('adds to an empty page, a list or a regular page and rejects ambiguous inserts', () => {
    const added = apply([insert], {type:'doc'})
    schema.nodeFromJSON(added).check()
    expect(added.content![0].content![0].text).toBe('Example')
    expect(() => apply([insert],added)).toThrow('duplicate')
    const next = {...insert,id:'10000000-0000-4000-8000-000000000091',position:'before',anchor:insert.id}
    expect(apply([next],added).content![0].attrs?.id).toBe(next.id)
    for (const position of ['before','after','inside']) {
      const output = apply([{...insert,position,anchor:id(3)}])
      schema.nodeFromJSON(output).check()
      expect(JSON.stringify(output)).toContain(insert.text)
    }
    expect(() => apply([{...insert,position:'before'}])).toThrow('invalid_insert')
    expect(() => apply([{...insert,html:'unsafe'}])).toThrow('invalid_insert')
  })
  it('moves nested bullets intact and preserves the source', () => {
    const result = apply([move])
    expect(result.content![0].content![1]).toEqual(doc.content![0].content![0])
    expect(JSON.stringify(doc.content![0].content![0])).toContain('Book hotel')
    schema.nodeFromJSON(result).check()
  })
  it('moves into a category and removes empty lists when moving out', () => {
    const result = apply([{ ...move, position: 'inside' }])
    expect(JSON.stringify(result.content![0].content![0])).toContain('Book hotel')
    const out = apply([{ ...move, id: id(2), position: 'before' }])
    expect(out.content![0].content![0].content).toHaveLength(1)
    schema.nodeFromJSON(result).check()
    schema.nodeFromJSON(out).check()
  })
  it('edits highlighted text and restores strikes without losing marks', () => {
    const source = structuredClone(doc)
    const runs = source.content![0].content![0].content![0].content!
    runs.push({type:'text', text:'12/24', marks:[{type:'highlight'}]})
    const result = apply([strike, { ...edit, find:'12/24', replacement:'12/26' }, { ...strike, enabled:false }], source)
    expect(result.content![0].content![0].content![0].content![1]).toEqual({
      type:'text', text:'12/26', marks:[{type:'highlight'}],
    })
    expect(() => apply([{...edit, find:'trip12'}],source)).toThrow('split')
  })
  it('rejects ambiguous IDs and linked text', () => {
    expect(() => apply([strike], { type:'doc', content:[list(item(1,'a'),item(1,'b'))] })).toThrow('duplicate')
    const source = structuredClone(doc)
    source.content![0].content![0].content![0].content![0].marks = [{type:'link', attrs:{href:'https://example.org'}}]
    expect(() => apply([edit],source)).toThrow('linked')
  })
  it.each([
    [move, { ...move, anchor:id(2) }], [{ ...move, anchor:id(1) }],
    [{ ...strike, id:id(9) }], [{ ...strike, action:'delete' }],
    [{ ...edit, replacement:'' }], [{ ...strike, enabled:'false' }],
    [{ ...edit, html:'invalid' }], Array(6).fill(strike),
  ])('rejects an unsafe or invalid batch %#', (...changes) => {
    const before = structuredClone(doc)
    expect(() => apply(changes)).toThrow()
    expect(doc).toEqual(before)
  })
})

const page = { id:id(8), title:'Sample tracker', updated_at:'2026-12-01T00:00:00Z', content:doc }
const batch = { page_id:page.id, updated_at:page.updated_at, changes:[move,edit,strike] }
const key = 'Bearer ltr_' + 'a'.repeat(64)
const request = (body: unknown, path='preview', auth=key) => new Request('https://example.org/agent-preview/v1/'+path, {
  method:'POST', headers:{ authorization:auth, 'content-type':'application/json' }, body:JSON.stringify(body),
})
function setup() {
  return {
    secret:'test'.repeat(10), now:() => 10000,
    record: vi.fn(async (..._args: unknown[]) => ({ status:200, updated_at:'new-version' })),
    render: vi.fn(async (content: Node, _blockIds: string[]) => {
      schema.nodeFromJSON(content).check()
      return new ArrayBuffer(3)
    }),
    fetchPages:vi.fn(async () => ({ status:200, pages:[page] })),
  }
}

describe('preview API', () => {
  it('binds an inserted line to the same destination through preview and approval', async () => {
    const deps = setup()
    const data = {...batch,changes:[insert]}
    const {entries,preview_id,expires_at} = await (await handlePreview(request(data),deps)).json()
    expect(entries[0].before).toBeNull()
    expect(entries[0].after.content[0].text).toBe('Example')
    const body = {...data,preview_id,expires_at}
    expect((await handlePreview(request(body,'preview.png'),deps)).status).toBe(200)
    deps.fetchPages.mockResolvedValueOnce({status:200,pages:[{...page,title:'Renamed'}]})
    expect((await handlePreview(request({...body,approved:true},'commit'),deps)).status).toBe(409)
    expect(deps.record).toHaveBeenCalledTimes(1)
  })
  it('supports key rotation, separate configuration and missing-secret rejection', async () => {
    const renderer = 'r'.repeat(64)
    const derived = await signingSecret(undefined, renderer)
    expect(derived).toMatch(/^[a-f0-9]{64}$/)
    expect(await signingSecret(undefined, renderer)).toBe(derived)
    expect(await signingSecret(undefined, 's'.repeat(64))).not.toBe(derived)
    expect(await signingSecret('override', renderer)).toBe('override')
    expect(await signingSecret(undefined, 'short')).toBe('')
  })
  it('renders the proposed tracker at the changed paragraph, once per distinct ID', async () => {
    const deps = setup()
    const result = await (await handlePreview(request(batch),deps)).json()
    expect(result.entries[0].before.position).toBe(1)
    expect(result.entries[0].after.position).toBe(2)
    expect(result.entries[0].after.children).toBe(1)
    const png = await handlePreview(request({...batch,preview_id:result.preview_id,expires_at:result.expires_at},'preview.png'),deps)
    expect(png.headers.get('content-type')).toBe('image/png')
    expect(png.headers.get('cache-control')).toContain('no-store')
    expect(deps.render).toHaveBeenCalledWith(apply(batch.changes), [id(1)], page.title)
    expect(deps.fetchPages).toHaveBeenCalledWith(expect.any(String),'read',page.id)
  })
  it('labels the destination section and category once after moving a line', () => {
    const bold = (label: string) => ({ ...text(label), marks:[{type:'bold'}] })
    const category: Node = item(5,'Category',[list(item(3,'Existing'))])
    category.content![0].content = [bold('Category')]
    const cell = { type:'tableCell', content:[
      {type:'paragraph',content:[bold('First')]}, list(item(1,'Moving')),
      {type:'paragraph',content:[bold('Second')]}, list(category),
    ] }
    const source = { type:'doc', content:[{type:'table',content:[{type:'tableRow',content:[cell]}]}] }
    expect(previewCaption(apply([move],source), [id(1),id(3)], page.title)).toBe('Second → Category')
  })
  it('preserves the real tracker layout while excluding private assets and link targets', () => {
    const line: Node = item(1,'Example')
    const doc: Node = { type:'doc', content:[{ type:'table', content:[{ type:'tableRow', content:[
      {type:'tableCell',attrs:{backgroundColor:'#CCFBF1'},content:[list(line),
        {type:'image',attrs:{id:'private-image'}}]},
    ] }] }] }
    line.content![0].content![0].marks = [
      { type:'highlight' }, { type:'link',attrs:{href:'https://private.example'} },
    ]
    const screenshot = forScreenshot(doc)
    expect(JSON.stringify(screenshot)).not.toContain('private')
    expect(JSON.stringify(doc)).toContain('private-image')
    expect(JSON.stringify(screenshot)).toContain('highlight')
    expect(JSON.stringify(screenshot)).toContain('#CCFBF1')
    schema.nodeFromJSON(screenshot).check()
  })
  it('rejects changed payloads, stale pages, different keys and expired receipts', async () => {
    const deps = setup()
    const {preview_id,expires_at} = await (await handlePreview(request(batch),deps)).json()
    const body = {...batch,preview_id,expires_at}
    for (const req of [
      request({...body,changes:[strike]},'preview.png'),
      request({...body,updated_at:'old'},'preview.png'),
      request(body,'preview.png',key.replace('aaa','bbb')),
      request({...body,expires_at:expires_at-1},'preview.png'),
    ]) expect((await handlePreview(req,deps)).status).toBe(409)
    deps.now = () => expires_at
    expect((await handlePreview(request(body,'preview.png'),deps)).status).toBe(410)
    expect(deps.render).not.toHaveBeenCalled()
  })
  it('only commits the signed proposal with explicit approval', async () => {
    const deps = setup()
    const {preview_id,expires_at} = await (await handlePreview(request(batch),deps)).json()
    const body = {...batch,preview_id,expires_at}
    const commit = (fields: object) => handlePreview(request({...body,...fields},'commit'),deps)
    expect((await commit({})).status).toBe(400)
    expect((await commit({approved:'true'})).status).toBe(400)
    expect((await commit({approved:true,content:doc})).status).toBe(400)
    expect((await commit({approved:true,changes:[strike]})).status).toBe(409)
    expect((await commit({approved:true,expires_at:1})).status).toBe(410)
    expect(deps.record).not.toHaveBeenCalled()
    await handlePreview(request(body,'preview.png'),deps)
    expect(deps.record).toHaveBeenCalledWith(expect.any(String),page.id,preview_id,expires_at)
    for (const status of [401,403,409,410]) {
      deps.record.mockResolvedValueOnce({status,updated_at:''})
      expect((await commit({approved:true})).status).toBe(status)
    }
    expect(await (await commit({approved:true})).json()).toEqual({saved:true,updated_at:'new-version'})
    expect(deps.record).toHaveBeenLastCalledWith(expect.any(String),page.id,preview_id,expires_at,
      {version:page.updated_at,original:doc,proposed:apply(batch.changes)})
  })
  it('fails closed before recording an unsuccessful render', async () => {
    const deps = setup()
    const {preview_id,expires_at} = await (await handlePreview(request(batch),deps)).json()
    deps.render.mockRejectedValueOnce(new Error())
    expect((await handlePreview(request({...batch,preview_id,expires_at},'preview.png'),deps)).status).toBe(503)
    expect(deps.record).not.toHaveBeenCalled()
  })
  it('fails closed on unapproved or invalid requests', async () => {
    const deps = setup()
    expect((await handlePreview(request(batch,'commit'),deps)).status).toBe(400)
    expect((await handlePreview(request(batch,'preview',''),deps)).status).toBe(401)
    expect((await handlePreview(request({...batch,changes:[{action:'delete',id:id(1)}]}),deps)).status).toBe(422)
    expect(deps.fetchPages).not.toHaveBeenCalled()
    for (const status of [401,404,429]) {
      deps.fetchPages.mockResolvedValueOnce({status,pages:[]})
      expect((await handlePreview(request(batch),deps)).status).toBe(status)
    }
    expect(deps.render).not.toHaveBeenCalled()
  })
})
