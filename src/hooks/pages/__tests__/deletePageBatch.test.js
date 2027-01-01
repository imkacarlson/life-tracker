import { describe, it, expect, vi } from 'vitest'
import { deletePageBatch } from '../deletePageBatch'

const makeIds = (count) => Array.from({ length: count }, (_, index) => `p${index}`)
const ok = (data = null) => ({ data, error: null })
const fail = (message) => ({ data: null, error: { message } })

const makeDb = (overrides = {}) => ({
  fetchContents: vi.fn(async (ids) => ok(ids.map((id) => ({ id, content: null })))),
  deleteRows: vi.fn(async () => ok()),
  fetchExisting: vi.fn(async (ids) => ok(ids.map((id) => ({ id })))),
  ...overrides,
})

describe('deletePageBatch', () => {
  it('deletes every page', async () => {
    const db = makeDb()
    const result = await deletePageBatch(makeIds(3), db)
    expect(result).toEqual({ deletedIds: makeIds(3), imagePaths: [], errorMessage: null })
    expect(db.deleteRows).toHaveBeenCalledTimes(1)
    expect(db.fetchExisting).not.toHaveBeenCalled()
  })

  it('carries on after a failed request and reports only what was deleted', async () => {
    const db = makeDb({
      deleteRows: vi.fn(async (ids) => (ids.includes('p0') ? fail('nope') : ok())),
    })
    const result = await deletePageBatch(makeIds(60), db)
    expect(result.deletedIds).toEqual(makeIds(60).slice(50))
    expect(result.errorMessage).toBe('nope')
  })

  it('counts pages as deleted when only the reply was lost', async () => {
    const db = makeDb({
      deleteRows: vi.fn(async () => fail('Failed to fetch')),
      fetchExisting: vi.fn(async () => ok([{ id: 'p1' }])),
    })
    const result = await deletePageBatch(makeIds(3), db)
    expect(result.deletedIds).toEqual(['p0', 'p2'])
    expect(result.errorMessage).toBe('Failed to fetch')
  })

  it('assumes nothing was deleted when the server cannot be asked', async () => {
    const db = makeDb({
      deleteRows: vi.fn(async () => fail('offline')),
      fetchExisting: vi.fn(async () => fail('offline')),
    })
    expect((await deletePageBatch(makeIds(2), db)).deletedIds).toEqual([])
  })

  it('does not delete pages whose content could not be read', async () => {
    const db = makeDb({ fetchContents: vi.fn(async () => fail('read failed')) })
    const result = await deletePageBatch(makeIds(2), db)
    expect(result).toEqual({ deletedIds: [], imagePaths: [], errorMessage: 'read failed' })
    expect(db.deleteRows).not.toHaveBeenCalled()
  })
})
