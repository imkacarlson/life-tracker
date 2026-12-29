import { buildTrackerContext, bucketForDate, resolveFlaggedDate } from '../_shared/dailyHelpers.ts'
import { UUID } from './blocks.ts'
import type { Node } from './blocks.ts'
import type { Page } from '../_shared/agentAccess.ts'
import { dateContexts } from './dateContext.ts'

export function dateQuery(params: URLSearchParams) {
  const keys = [...params.keys()]
  const asOf = params.get('as_of')
  if (keys.length !== new Set(keys).size || keys.some(k => !['as_of', 'template'].includes(k)) ||
      !asOf || !resolveFlaggedDate(asOf, asOf) ||
      (params.has('template') && params.get('template') !== 'daily')) return null
  return { asOf, template: params.has('template') }
}

// Keep all buckets so a client can change its horizon without another read.
// Never send the serializer's markdown, which can contain hidden URLs.
export function dateRows(page: Page, asOf: string) {
  const ctx = buildTrackerContext([page], asOf)
  const byId = new Map(ctx.candidates.map(c => [c.cid, c]))
  const wanted = new Set<string>()
  for (const cid of ctx.highlightedCids) {
    const id = ctx.cidToBlockId.get(cid)
    if (id) wanted.add(id)
  }
  const contexts = page.content ? dateContexts(page.content, wanted) : new Map()
  return Array.from(ctx.highlightedCids, cid => {
    const candidate = byId.get(cid)
    const id = ctx.cidToBlockId.get(cid)
    return {
      cid, block_id: id && UUID.test(id) ? id : null,
      text: ctx.cidToText.get(cid),
      context: id ? contexts.get(id) : undefined,
      highlights: ctx.cidSegments.get(cid)?.filter(s => s.highlighted).map(s => s.text),
      candidate: candidate ?? null,
      bucket: candidate ? bucketForDate(new Date(candidate.deterministicIso), new Date(asOf)) : null,
    }
  })
}

// Only expose the visible template subset the offline builder can round-trip.
export function projectTemplate(doc: Node | null) {
  if (!doc) return []
  function clean(node: Node): Node {
    if (node.type === 'text') {
      const marks = (node.marks ?? []).map(({ type }) => {
        if (!['bold', 'italic', 'strike', 'underline', 'code'].includes(type)) throw new Error()
        return { type }
      })
      return { type: 'text', text: node.text, marks }
    }
    if (!['paragraph', 'bulletList', 'listItem', 'hardBreak'].includes(node.type)) throw new Error()
    return { type: node.type, content: (node.content ?? []).map(clean) }
  }
  try {
    return (doc.content ?? []).map(clean)
  } catch {
    return null
  }
}
