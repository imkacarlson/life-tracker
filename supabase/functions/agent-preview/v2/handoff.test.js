import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { getSchema } from '@tiptap/core'
import { renderExtensions } from '../../../../api/_lib/renderExtensions.js'
import { handleDocuments } from './handler.js'

// Exercise the published examples exactly as a connector would. Database
// admission and locking have a separate rollback test in scripts/test-agent-v2.
it('walks the handoff examples through revision, review, commit and reviewed undo', async () => {
  const guide = readFileSync(new URL('../../../../docs/agent-documents.md', import.meta.url), 'utf8')
  const [proposal, move] = [...guide.matchAll(/```json\s+([\s\S]+?)```/g)].map(match => JSON.parse(match[1]))
  const { page_id, updated_at } = proposal.pages[0]
  const page = { id: page_id, updated_at, title: 'Demo', content: { type: 'doc', content: [] } }
  const schema = getSchema(renderExtensions)
  let draft
  let receipt
  const deps = {
    fetchPages: async () => ({ status: 200, pages: [structuredClone(page)] }),
    render: async ({ doc }) => {
      schema.nodeFromJSON(doc).check()
      return new Uint8Array([1])
    },
    rpc: async (_, action, args) => {
      if (action === 'capabilities') return { status: 200, write: true, owner: 'private' }
      if (action === 'propose') {
        draft = { draft_id: args.draft_id ?? crypto.randomUUID(), revision: crypto.randomUUID() }
        receipt = { ...structuredClone(args), reviewed: new Set() }
        return { status: 200, ...draft }
      }
      if (args.revision !== draft.revision) return { status: 409 }
      if (action === 'rendered') receipt.reviewed.add(args.panel)
      if (action === 'commit') {
        if (receipt.reviewed.size !== receipt.panels) return { status: 409 }
        page.content = receipt.payload.pages[0].content
        schema.nodeFromJSON(page.content).check()
        page.updated_at = '2026-12-21T00:00:00Z'
        receipt.result = { saved: true, pages: [{ page_id, updated_at: page.updated_at }] }
      }
      return { status: 200, payload: structuredClone(receipt.payload), result: receipt.result }
    }
  }
  async function call(path, data) {
    return handleDocuments(new Request('https://example.org/agent-preview/v2/' + path, {
      method: 'POST', headers: { Authorization: 'Bearer ltr_' + 'a'.repeat(64), 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    }), deps)
  }
  expect(await (await call('capabilities', {})).text()).not.toContain('private')
  const validation = await call('validate', proposal)
  expect(await validation.json()).toMatchObject({ valid: true, panel_count: expect.any(Number) })
  expect(draft).toBeUndefined()
  expect(page.content.content).toHaveLength(0)
  const read = deps.fetchPages
  deps.fetchPages = async () => ({ status: 429 })
  const limited = await call('validate', proposal)
  expect(limited.status).toBe(429)
  expect(await limited.json()).toMatchObject({ limit: 'reads', window_seconds: 60 })
  deps.fetchPages = read
  const first = await (await call('propose', proposal)).json()
  const initial = { draft_id: first.draft_id, revision: first.revision }
  const revised = await (await call('revise', { ...initial, pages: [{ page_id, operations: [move] }] })).json()
  expect(revised.revision).not.toBe(first.revision)
  expect((await call('commit', { ...initial, approved: true })).status).toBe(409)
  const key = { draft_id: revised.draft_id, revision: revised.revision }
  const pending = await (await call('draft', { ...key, page_id })).json()
  expect(JSON.stringify(pending.blocks[1].content[1])).toContain('Review notes')
  expect(page.content.content).toHaveLength(0)
  expect((await call('commit', { ...key, approved: true })).status).toBe(409)
  for (const { panel } of revised.panels) {
    expect((await call('review.png', { ...key, panel })).status).toBe(200)
  }
  expect(await (await call('commit', { ...key, approved: true })).json()).toMatchObject({ saved: true })
  expect((await (await call('status', key)).json()).result.saved).toBe(true)
  const undo = await (await call('undo', key)).json()
  expect(undo.panels[0].side).toBe('before')
  expect(page.content.content.length).toBe(2)
})
