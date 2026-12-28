import { readerHash } from '../../_shared/agentAccess.ts'
import { check, Fault, inspect, isId, locate, marks, blocks, validText } from './model.js'
import { edit, operations } from './edit.js'
import { describePanel, focus, review, sameContent, screenshot } from './review.js'
import { defaults, layoutOptions, layoutPanels } from './layout.js'
import { prepareAssets, uploadAssets } from './assets.js'

const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
const json = (data, status = 200) => Response.json(data, { headers, status })
const routes = ['capabilities', 'inspect', 'render.png', 'validate', 'propose', 'revise', 'review.png', 'commit', 'status', 'undo', 'draft']
const limits = { bytes: 65536, pages: 4, operations_per_page: 50, panels: 32, minutes: 15,
  pending_drafts: 10, counted_reads_per_minute: 30 }

async function body(req) {
  const reader = req.body?.getReader()
  check(reader, 'missing_body', 400)
  const bytes = new Uint8Array(limits.bytes)
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (size + value.length > bytes.length) { await reader.cancel();throw new Fault('too_large', 413) }
    bytes.set(value, size)
    size += value.length
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size)))
}

function references(ops) {
  const refs = []
  function visit(x, depth) {
    check(depth < 50)
    if (!x || typeof x !== 'object') return
    if (x.reference) refs.push(x.reference)
    for (const v of Object.values(x)) visit(v, depth + 1)
  }
  visit(ops, 0)
  return refs
}

export async function handleDocuments(req, deps) {
  try {
    const url = new URL(req.url)
    const route = url.pathname.split('/').pop()
    check(routes.includes(route) && url.pathname === '/agent-preview/v2/' + route && !url.search, 'not_found', 404)
    check(req.method === 'POST' && req.headers.get('content-type')?.split(';')[0] === 'application/json', 'post_json', 400)
    const hash = await readerHash(req)
    check(hash, 'unauthorized', 401)
    const input = await body(req)
    const call = async(action, args = {}) => {
      const data = await deps.rpc(hash, action, args)
      check(data?.status === 200, ({ 403: 'denied', 409: 'stale_or_incomplete_review', 410: 'expired', 429: 'rate_limited' })[data?.status] ?? 'unavailable', data?.status ?? 503)
      return data
    }
    const me = await deps.fetchPages(hash, 'me', null)
    check(me.status === 200, 'access_denied', me.status)
    const caps = await call('capabilities')
    if (route === 'capabilities') {
      const enabled = operations.filter(op => (op !== 'image' || caps.add_media) && (op !== 'webLink' || caps.add_web_links))
      return json({ write: caps.write, manage_pages: caps.manage_pages, version: 2, operations: enabled, marks, blocks, limits, routes, preview: defaults })
    }
    const cache = new Map()
    async function read(id, version) {
      check(isId(id), 'invalid_page')
      if (!cache.has(id)) {
        check(cache.size < 10, 'source_limit')
        const response = await deps.fetchPages(hash, 'read', id)
        check(response.status === 200, 'read_denied', response.status)
        const p = response.pages?.[0]
        check(p?.id === id && p.content?.type === 'doc', 'invalid_document')
        cache.set(id, p)
      }
      const p = cache.get(id)
      check(!version || p.updated_at === version, 'refresh_page', 409)
      return p
    }
    async function png(all, key) {
      const panel = input.panel ?? 0
      check(Number.isInteger(panel) && all[panel], 'missing_panel')
      const bytes = await deps.render(screenshot(all[panel]))
      check(bytes?.byteLength, 'render_failed', 503)
      if (key) await call('rendered', { ...key, panel })
      return new Response(bytes, { headers: { ...headers, 'Content-Type': 'image/png', 'X-Panel-Count': String(all.length) } })
    }
    if (route === 'inspect' || route === 'render.png') {
      const { content, ...meta } = await read(input.page_id, input.updated_at)
      if (route === 'render.png') {
        check(input.updated_at, 'version_required')
        return await png(layoutPanels(focus(content, input.target), content, meta.is_tracker_page, layoutOptions(input.preview)))
      }
      const entries = focus(content, input.target)
      const offset = input.offset ?? 0
      check(Number.isInteger(offset) && offset >= 0 && (!offset || input.updated_at))
      return json({ ...meta, blocks: entries.slice(offset, offset + 50).map(x => inspect(x.node, input.outline === true)),
        next_offset: offset + 50 < entries.length ? offset + 50 : null })
    }
    let pages = [], key = {}, priorPreview
    if (route === 'validate') {
      check(caps.write, 'denied', 403)
      check(input.draft_id === undefined && input.revision === undefined, 'new_proposal_only', 400)
    } else if (route !== 'propose') {
      check(isId(input.draft_id) && isId(input.revision), 'revision_required')
      key = { draft_id: input.draft_id, revision: input.revision }
      if (route === 'status') return json(await call('status', key))
      if (route === 'commit') {
        check(input.approved === true, 'approval_required', 400)
        await uploadAssets(await call('load', key), deps.upload)
        return json((await call('commit', { ...key, approved: true })).result)
      }
      if (route === 'undo') {
        const prior = await call('undo', key)
        check(caps.write && !prior.payload.media, 'undo_unavailable')
        for (const page of prior.payload.pages) {
          check(page.base, 'cannot_undo_creation')
          const base = await read(page.id)
          check(Date.parse(base.updated_at) === Date.parse(prior.result.pages.find(x => x.page_id === page.id).updated_at) &&
            sameContent(base.content, page.content) && base.title === page.title &&
            base.section_id === page.section_id, 'refresh_page', 409)
          pages.push({ id: base.id, base, content: page.base.content, title: page.base.title, section_id: page.base.section_id, names: {} })
        }
        key = {}
      } else {
        const { payload } = await call('load', key)
        pages = payload.pages
        // Existing drafts must keep their original panel numbering until revised.
        if (route === 'review.png') {
          check(input.preview === undefined, 'revise_to_change_preview')
          return await png(review(pages, payload.grouped === true, payload.preview), key)
        }
        priorPreview = payload.preview
      }
      if (route === 'draft') {
        const p = pages.find(x => x.id === input.page_id)
        check(p, 'unknown_draft_page')
        return json({ page_id: p.id, ids: p.names, blocks: focus(p.content, input.target).map(x => inspect(x.node)) })
      }
      for (const p of pages) if (p.base) await read(p.id, p.base.updated_at)
    }
    const preview = layoutOptions(input.preview, priorPreview)
    const reflow = route === 'revise' && input.preview !== undefined && input.pages === undefined
    if (route === 'undo' || reflow) input.pages = []
    check(Array.isArray(input.pages) && (route === 'undo' || reflow || input.pages.length > 0) && input.pages.length <= limits.pages, 'invalid_pages')
    const seen = new Set()
    for (const change of input.pages) {
      let p = pages.find(x => x.id === change.page_id)
      if (route === 'revise') check(p, 'unknown_draft_page')
      else {
        const create = change.create === true
        check(create ? !change.page_id && isId(change.section_id) : !!change.updated_at, 'version_or_section_required')
        const base = create ? null : await read(change.page_id, change.updated_at)
        p = { id: base?.id ?? crypto.randomUUID(), base, content: base?.content ?? { type: 'doc', content: [] },
          section_id: base?.section_id, title: base?.title, names: {} }
        pages.push(p)
      }
      check(!seen.has(p.id), 'duplicate_page')
      seen.add(p.id)
      if (change.title !== undefined || change.section_id !== undefined || !p.base) {
        check(caps.manage_pages, 'page_management_disabled', 403)
        if (change.title !== undefined) p.title = change.title
        if (change.section_id !== undefined) p.section_id = change.section_id
        check(isId(p.section_id) && validText(p.title) && p.title.trim() && p.title.length <= 200, 'invalid_location')
      }
      const ops = change.operations ?? []
      check(Array.isArray(ops) && ops.length <= limits.operations_per_page, 'batch_limit')
      const refs = new Map(), sources = new Map()
      for (const ref of references(ops)) {
        const source = await read(ref.page_id)
        if (ref.block_id) locate(source.content, ref.block_id)
        const params = new URLSearchParams()
        if (source.notebook_id) params.set('nb', source.notebook_id)
        if (source.section_id) params.set('sec', source.section_id)
        params.set('pg', source.id)
        if (ref.block_id) params.set('block', ref.block_id)
        refs.set(source.id + '|' + (ref.block_id ?? ''), '#' + params)
        ;(p.links ??= []).push({ page_id: source.id, title: source.title, block_id: ref.block_id })
      }
      for (const op of ops) if (op.source_page) {
        check(op.source_version, 'source_version_required')
        sources.set(op.source_page, (await read(op.source_page, op.source_version)).content)
      }
      const uploads = prepareAssets(ops, p, caps)
      p.content = edit(p.content, ops, refs, p.names, sources, uploads)
      check(p.content.content.length, 'empty_page')
    }
    const manifest = review(pages, true, preview).map(describePanel)
    // Exercise the real editor and layout without allocating a draft or issuing review credentials.
    if (route === 'validate') {
      check(caps.add_web_links || !pages.some(p => p.urls?.length), 'denied', 403)
      return json({ valid: true, panel_count: manifest.length })
    }
    const media = pages.some(p => Object.keys(p.assets ?? {}).length > 0)
    const web = pages.some(p => p.urls?.length)
    const draft = await call('propose', { ...key, payload: { pages, media, web, grouped: true, preview }, panels: manifest.length })
    return json({ ...draft, preview, panels: manifest, pages: pages.map(p => ({ page_id: p.id, title: p.title,
      section_id: p.section_id, previous_title: p.base?.title, previous_section_id: p.base?.section_id,
      ids: p.names, created: !p.base, added_urls: p.urls ?? [], references: p.links ?? [] })) })
  } catch (e) {
    if (e instanceof Fault) {
      const failure = { error: e.message }
      if (e.status === 429) {
        if (['read_denied', 'access_denied'].includes(e.message)) return json({ ...failure, limit: 'reads', window_seconds: 60 }, 429)
        if (e.message === 'rate_limited') return json({ ...failure, limit: 'pending_drafts', draft_minutes: limits.minutes }, 429)
      }
      return json(failure, e.status)
    }
    if (e instanceof TypeError || e instanceof SyntaxError) return json({ error: 'invalid_request' }, 400)
    return json({ error: 'unavailable' }, 503)
  }
}
