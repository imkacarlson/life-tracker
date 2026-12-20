import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { handlePreview } from './handler.ts'
import { handleDocuments } from './v2/handler.js'
import type { FetchPages } from '../_shared/agentAccess.ts'
import { signingSecret } from './signing.ts'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
})
const endpoint = Deno.env.get('RENDER_ENDPOINT_URL')
const renderSecret = Deno.env.get('RENDER_SHARED_SECRET')
const secret = await signingSecret(Deno.env.get('AGENT_PREVIEW_SECRET'), renderSecret)

const fetchPages: FetchPages = async (hash, operation, pageId) => {
  const { data, error } = await db.rpc('agent_page_fetch', {
    p_hash: hash, p_operation: operation, p_page: pageId, p_query: null, p_offset: 0,
  })
  if (error) throw error
  return data
}

async function render(body: object) {
  if (!endpoint || !renderSecret || new URL(endpoint).protocol !== 'https:') throw new Error()
  const res = await fetch(endpoint, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { 'Content-Type': 'application/json', 'x-render-secret': renderSecret },
    body: JSON.stringify(body),
  })
  if (!res.ok || res.headers.get('content-type')?.split(';')[0] !== 'image/png') throw new Error()
  return res.arrayBuffer()
}

const documents = {
  fetchPages,
  async upload(path: string, bytes: Uint8Array) {
    const { error } = await db.storage.from('tracker-images').upload(path, bytes, {
      contentType: 'image/png', upsert: false,
    })
    if (error) throw error
  },
  async rpc(hash: string, action: string, input: object) {
    const { data, error } = await db.rpc('agent_documents', {
      p_hash: hash, p_action: action, p_input: input,
    })
    if (error) throw error
    return data
  },
  render({ doc, caption, width }: { doc: { content: unknown[] }, caption: string, width?: number }) {
    // Each panel already contains only the selected content. Avoid the
    // yellow search overlay so actual cell and text colors remain visible.
    const label = { type: 'paragraph', content: [{ type: 'text', text: caption, marks: [{ type: 'bold' }] }] }
    const content = caption ? { type: 'doc', content: [label, ...doc.content] } : doc
    return render({ content, fitContent: true, width })
  },
}

Deno.serve(req => new URL(req.url).pathname.startsWith('/agent-preview/v2/')
  ? handleDocuments(req, documents)
  : handlePreview(req, {
  secret,
  async record(hash, pageId, receipt, expires, save) {
    const { data, error } = await db.rpc('agent_tracker_preview', {
      p_hash: hash, p_page: pageId, p_receipt: receipt, p_expires: expires,
      p_version: save?.version ?? null, p_original: save?.original ?? null,
      p_proposed: save?.proposed ?? null,
    })
    if (error) throw error
    return data
  },
  fetchPages,
  render: (content, blockIds, caption) => render({ content, blockIds, caption, requireCrop: true }),
}))
