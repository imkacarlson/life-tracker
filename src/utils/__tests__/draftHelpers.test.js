import { describe, it, expect } from 'vitest'
import { classifyDraft, detectConflict, detectSaveConflict, draftMatchesServerContent } from '../draftHelpers'

describe('draftMatchesServerContent', () => {
  const content = { type: 'doc', content: [{ type: 'paragraph' }] }

  it('matches only when both content snapshots exist and are identical', () => {
    expect(draftMatchesServerContent({ content }, { content })).toBe(true)
    expect(draftMatchesServerContent({ content }, { content: { type: 'doc' } })).toBe(false)
    expect(draftMatchesServerContent({ content }, null)).toBe(false)
    expect(draftMatchesServerContent({ title: 'metadata only' }, { content })).toBe(false)
  })
})

describe('detectConflict', () => {
  // Server and draft with DIFFERENT content (the conflict-worthy case).
  const serverRow = (updatedAt) => ({
    updated_at: updatedAt,
    content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'server' }] }] },
    title: 'Server Title',
  })

  const draft = (ts) => ({
    ts,
    content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'draft' }] }] },
    title: 'Draft Title',
  })

  it('returns conflict when server is newer than draft and content differs', () => {
    const server = serverRow('2026-03-25T12:00:00.000Z')
    const d = draft(new Date('2026-03-25T11:00:00.000Z').getTime())
    const result = detectConflict('page-1', server, d)
    expect(result).not.toBeNull()
    expect(result.pageId).toBe('page-1')
    expect(result.serverUpdatedAt).toBe('2026-03-25T12:00:00.000Z')
    expect(result.draftTs).toBe(d.ts)
    expect(result.serverContent).toBe(server.content)
    expect(result.draftContent).toBe(d.content)
  })

  it('protects a legacy draft even when its clock is ahead', () => {
    const server = serverRow('2026-03-25T11:00:00.000Z')
    const d = draft(new Date('2026-03-25T12:00:00.000Z').getTime())
    expect(detectConflict('page-1', server, d)).not.toBeNull()
  })

  it('protects different edits even with identical timestamps', () => {
    const ts = new Date('2026-03-25T12:00:00.000Z').getTime()
    const server = serverRow('2026-03-25T12:00:00.000Z')
    const d = draft(ts)
    expect(detectConflict('page-1', server, d)).not.toBeNull()
  })

  it('returns null when pageId is null', () => {
    const server = serverRow('2026-03-25T12:00:00.000Z')
    const d = draft(1000)
    expect(detectConflict(null, server, d)).toBeNull()
  })

  it('returns null when serverRow is null', () => {
    expect(detectConflict('page-1', null, draft(1000))).toBeNull()
  })

  it('returns null when draft is null', () => {
    expect(detectConflict('page-1', serverRow('2026-03-25T12:00:00.000Z'), null)).toBeNull()
  })

  it('returns null when draft.ts is falsy (0)', () => {
    expect(detectConflict('page-1', serverRow('2026-03-25T12:00:00.000Z'), draft(0))).toBeNull()
  })

  it('handles Postgres +00:00 format correctly', () => {
    // Supabase sometimes returns +00:00 instead of Z
    const server = serverRow('2026-03-25T12:00:00.000+00:00')
    const d = draft(new Date('2026-03-25T11:00:00.000Z').getTime())
    const result = detectConflict('page-1', server, d)
    expect(result).not.toBeNull()
    expect(result.pageId).toBe('page-1')
  })

  it('returns null when updated_at is null (NaN guard)', () => {
    const server = serverRow(null)
    const d = draft(new Date('2026-03-25T11:00:00.000Z').getTime())
    expect(detectConflict('page-1', server, d)).toBeNull()
  })

  it('returns null when updated_at is malformed (NaN guard)', () => {
    const server = serverRow('not-a-date')
    const d = draft(new Date('2026-03-25T11:00:00.000Z').getTime())
    expect(detectConflict('page-1', server, d)).toBeNull()
  })

  // Content equality tests (issue #99: prevent false conflict on stale drafts)

  it('returns null when content is identical even if server is newer', () => {
    const sharedContent = { type: 'doc', content: [{ type: 'paragraph' }] }
    const server = { updated_at: '2026-03-25T12:00:00.000Z', content: sharedContent, title: 'Title' }
    const d = { ts: new Date('2026-03-25T11:00:00.000Z').getTime(), content: sharedContent, title: 'Title' }
    expect(detectConflict('page-1', server, d)).toBeNull()
  })

  it('returns null when content is identical and draft is newer', () => {
    const sharedContent = { type: 'doc', content: [{ type: 'paragraph' }] }
    const server = { updated_at: '2026-03-25T11:00:00.000Z', content: sharedContent, title: 'Title' }
    const d = { ts: new Date('2026-03-25T12:00:00.000Z').getTime(), content: sharedContent, title: 'Title' }
    expect(detectConflict('page-1', server, d)).toBeNull()
  })

  it('preserves title-only edits', () => {
    const sharedContent = { type: 'doc', content: [{ type: 'paragraph' }] }
    const server = { updated_at: '2026-03-25T12:00:00.000Z', content: sharedContent, title: 'Server' }
    const d = { ts: new Date('2026-03-25T11:00:00.000Z').getTime(), content: sharedContent, title: 'Draft' }
    expect(detectConflict('page-1', server, d)).not.toBeNull()
  })

  it('returns conflict when content differs and server is newer', () => {
    const server = {
      updated_at: '2026-03-25T12:00:00.000Z',
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A' }] }] },
      title: 'Title',
    }
    const d = {
      ts: new Date('2026-03-25T11:00:00.000Z').getTime(),
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'B' }] }] },
      title: 'Title',
    }
    const result = detectConflict('page-1', server, d)
    expect(result).not.toBeNull()
    expect(result.pageId).toBe('page-1')
  })

  it('returns null when draft.content is missing', () => {
    const server = serverRow('2026-03-25T12:00:00.000Z')
    const d = { ts: new Date('2026-03-25T11:00:00.000Z').getTime(), title: 'Draft' }
    expect(detectConflict('page-1', server, d)).toBeNull()
  })
})

describe('detectSaveConflict', () => {
  const doc = (text) => ({
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  })

  it('flags a conflict even when the local edit is newer than the server write', () => {
    // The real-world case: laptop saved at 12:00, then the phone (still holding
    // the pre-laptop copy) typed at 12:05. The phone's edit is newer by the
    // clock, but saving it would erase the laptop's work.
    const server = { updated_at: '2026-03-25T12:00:00.000Z', content: doc('laptop'), title: 'T' }
    const local = { ts: Date.parse('2026-03-25T12:05:00.000Z'), content: doc('phone'), title: 'T' }
    const result = detectSaveConflict('page-1', server, local)
    expect(result).toMatchObject({
      pageId: 'page-1',
      serverContent: doc('laptop'),
      draftContent: doc('phone'),
      serverUpdatedAt: '2026-03-25T12:00:00.000Z',
    })
  })

  it('returns null when the server already holds exactly what we tried to save', () => {
    const server = { updated_at: '2026-03-25T12:00:00.000Z', content: doc('same'), title: 'T' }
    const local = { ts: Date.parse('2026-03-25T12:05:00.000Z'), content: doc('same'), title: 'T' }
    expect(detectSaveConflict('page-1', server, local)).toBeNull()
  })

  it('flags a conflict when only the title differs', () => {
    const server = { updated_at: '2026-03-25T12:00:00.000Z', content: doc('same'), title: 'Renamed' }
    const local = { ts: Date.now(), content: doc('same'), title: 'Old' }
    expect(detectSaveConflict('page-1', server, local)).not.toBeNull()
  })

  it('returns null without a server row or local content', () => {
    expect(detectSaveConflict('page-1', null, { content: doc('x') })).toBeNull()
    expect(detectSaveConflict('page-1', { content: doc('x') }, { title: 'T' })).toBeNull()
  })
})

describe('offline recovery', () => {
  const server = { title: 'Demo', updated_at: '2030-01-01T00:00:00.000001Z',
    content: { type: 'doc', content: [{ type: 'paragraph' }] } }
  const draft = { title: 'Demo', ts: 1, baseUpdatedAt: server.updated_at,
    content: { type: 'doc', content: [] } }

  it('retries only against the original revision, including microseconds', () => {
    expect(classifyDraft('p', server, draft).kind).toBe('retry')
    const changed = { ...server, updated_at: '2030-01-01T00:00:00.000002Z' }
    expect(classifyDraft('p', changed, draft).kind).toBe('conflict')
  })

  it('recognizes a confirmed save despite JSONB key ordering', () => {
    const content = { content: server.content.content, type: 'doc' }
    expect(classifyDraft('p', server, { ...draft, content }).kind).toBe('saved')
  })
})
