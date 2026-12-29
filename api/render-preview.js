// Vercel serverless function: render a tracker page (or a proposed edit) to a
// PNG preview. Called server-to-server by the agent-preview edge function, which
// authenticates with a shared secret. Runs on Node 22 (see package.json engines)
// because @sparticuz/chromium requires it.
//
// Heavy modules (chromium, puppeteer, linkedom, tiptap) are imported lazily
// inside renderPage so a load failure surfaces as a catchable error with detail,
// instead of an opaque FUNCTION_INVOCATION_FAILED at cold start.

import { collectStoragePaths, applySignedUrls } from './_lib/hydrateImages.js'

const IMAGE_BUCKET = 'tracker-images'
const SIGNED_URL_TTL = 3600

/**
 * Render a tracker doc to a PNG buffer. The doc comes either from a proposed edit
 * (`content` in the request — not yet saved to `pages`) or, when only a `pageId`
 * is given, from the stored page. Either way its images are signed before render.
 */
async function renderDoc({ pageId, content, blockIds, fitContent, requireCrop, caption, width }) {
  const { createClient } = await import('@supabase/supabase-js')
  const { renderTrackerPng } = await import('./_lib/renderTracker.js')

  const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
  )

  let docContent = content
  if (!docContent) {
    const { data: page, error } = await supabase
      .from('pages')
      .select('content, title')
      .eq('id', pageId)
      .single()
    if (error || !page) {
      const err = new Error('Page not found')
      err.code = 'NOT_FOUND'
      throw err
    }
    docContent = page.content
  }

  const paths = new Set()
  collectStoragePaths(docContent, paths)
  const signedMap = {}
  for (const storagePath of paths) {
    const { data: signed } = await supabase.storage
      .from(IMAGE_BUCKET)
      .createSignedUrl(storagePath, SIGNED_URL_TTL)
    if (signed?.signedUrl) signedMap[storagePath] = signed.signedUrl
  }
  const hydrated = applySignedUrls(docContent, signedMap)

  return await renderTrackerPng({ content: hydrated, blockIds, fitContent, requireCrop, caption, width })
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' })
    return
  }

  const provided = req.headers['x-render-secret']
  const expected = process.env.RENDER_SHARED_SECRET
  if (!expected || provided !== expected) {
    res.status(401).json({ error: 'Unauthorized' })
    return
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body ?? {}
    const { pageId, content } = body
    // Accept blockIds[] (multi-block highlight); keep blockId as a one-element alias.
    const blockIds = Array.isArray(body.blockIds)
      ? body.blockIds
      : body.blockId
        ? [body.blockId]
        : []
    if (!pageId && !content) {
      res.status(400).json({ error: 'pageId or content is required' })
      return
    }

    const png = await renderDoc({
      pageId, content, blockIds,
      fitContent: body.fitContent === true,
      width: body.fitContent === true ? body.width : undefined,
      requireCrop: body.requireCrop === true,
      caption: typeof body.caption === 'string' ? body.caption : '',
    })
    res.setHeader('Content-Type', 'image/png')
    res.setHeader('Cache-Control', 'no-store')
    res.status(200).send(png)
  } catch (err) {
    if (err?.code === 'NOT_FOUND') {
      res.status(404).json({ error: 'Page not found' })
      return
    }
    console.error('render-preview error:', err)
    res.status(500).json({ error: 'Render failed', detail: String(err?.stack || err).slice(0, 1200) })
  }
}
