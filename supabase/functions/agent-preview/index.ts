import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { handlePreview } from './handler.ts'
import { signingSecret } from './signing.ts'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
})
const endpoint = Deno.env.get('RENDER_ENDPOINT_URL')
const renderSecret = Deno.env.get('RENDER_SHARED_SECRET')
const secret = await signingSecret(Deno.env.get('AGENT_PREVIEW_SECRET'), renderSecret)

Deno.serve(req => handlePreview(req, {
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
  async fetchPages(hash, _op, pageId) {
    const { data, error } = await db.rpc('agent_page_fetch', {
      p_hash: hash, p_operation: 'read', p_page: pageId,
      p_query: null, p_offset: 0,
    })
    if (error) throw error
    return data
  },
  async render(content, blockIds, caption) {
    if (!endpoint || !renderSecret || new URL(endpoint).protocol !== 'https:') throw new Error()
    const res = await fetch(endpoint, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { 'Content-Type': 'application/json', 'x-render-secret': renderSecret },
      body: JSON.stringify({ content, blockIds, caption, requireCrop: true }),
    })
    if (!res.ok || res.headers.get('content-type')?.split(';')[0] !== 'image/png') throw new Error()
    return res.arrayBuffer()
  },
}))
