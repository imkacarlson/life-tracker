import { afterEach, describe, expect, it, vi } from 'vitest'
import { createScoreboardCache, fetchTeamGames, type Team } from './espn.ts'
import { fetchTeamContext } from './teamContext.ts'
import { createEspnCache } from './espnCache.ts'

const now = new Date('2026-12-20T06:00:00Z')
const team = { league: 'nba', sport: 'basketball', espn_team_id: '11', name: 'pacers' } as Team
function event(completed: boolean) {
  return {
    id: 'last', date: '2026-12-20T03:00:00Z',
    competitions: [{
      status: { type: { completed, state: completed ? 'post' : 'in' } },
      competitors: [
        { team: { id: '11', abbreviation: 'IND' }, score: '100', winner: true },
        { team: { id: '27', displayName: 'Wizards' }, score: '98' },
      ],
    }],
  }
}

// A fresh worker on every poll, sharing only the database rows.
function fixture() {
  const rows = new Map()
  const db = { from: () => {
    const filters: Record<string, string> = {}
    return {
      select() { return this },
      abortSignal() { return this },
      eq(k: string, v: string) { filters[k] = v; return this },
      gt(k: string, v: string) { filters[k] = v; return this },
      maybeSingle() {
        const row = rows.get(filters.key)
        return { data: row?.url === filters.url && row.expires_at > filters.expires_at ? row : null }
      },
      upsert(row: any) { rows.set(row.key, row); return this },
    }
  } }
  const store = createEspnCache(db as any)
  const poll = (when = now, cache = createScoreboardCache(), target = team) =>
    fetchTeamGames(target, when, cache, undefined, store)
  return { store, poll }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('ESPN outbound requests', () => {
  it('keeps checking an overnight game through final, then reuses only yesterday', async () => {
    const { poll } = fixture()
    let done = false
    const request = vi.fn(async (url: string) =>
      Response.json({ events: url.includes('20261219') ? [event(done)] : [] }))
    vi.stubGlobal('fetch', request)
    expect((await poll()).completed).toHaveLength(0)
    done = true
    const cache = createScoreboardCache()
    expect((await poll(now, cache)).completed[0].teamScore).toBe(100)
    await poll(now, cache, { ...team, espn_team_id: '27' })
    expect(request).toHaveBeenCalledTimes(4)
    expect((await poll()).completed).toHaveLength(1)
    expect(request).toHaveBeenCalledTimes(5)
    expect(request.mock.calls[4][0]).toContain('20261220')
    expect((await poll(new Date('2026-12-21T06:00Z'))).completed).toHaveLength(0)
    expect(request).toHaveBeenCalledTimes(7)
  })

  it('does not cache failures or retry a blocked scoreboard', async () => {
    const { poll } = fixture()
    const request = vi.fn(async () => new Response('', { status: 429 }))
    vi.stubGlobal('fetch', request)
    await expect(poll()).rejects.toMatchObject({ status: 429 })
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('shares standings and schedule, expires independently, and skips the team fallback', async () => {
    vi.useFakeTimers()
    const { store } = fixture()
    const next = { ...event(false), id: 'next', date: '2026-12-22T03:00:00Z' }
    const urls: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.includes('kalshi.com')) return Response.json({ markets: [] })
      urls.push(url)
      return Response.json(url.endsWith('/schedule') ? { events: [next] } : { children: [] })
    })
    const card = () => fetchTeamContext(team, 'last', null, now, store, event(true))
    expect((await card()).nextGame?.opponentName).toBe('Wizards')
    await card()
    expect(urls).toHaveLength(2)
    vi.advanceTimersByTime(11 * 60000)
    await card()
    expect(urls).toHaveLength(3)
    expect(urls[2]).toContain('standings')
    vi.advanceTimersByTime(60 * 60000)
    await card()
    expect(urls).toHaveLength(5)
  })

  it('still finds a playoff game omitted by the schedule', async () => {
    const { store } = fixture()
    const next = { ...event(false), id: 'next', date: '2026-12-22T03:00:00Z' }
    vi.stubGlobal('fetch', async (url: string) => Response.json(url.endsWith('/teams/11')
      ? { team: { nextEvent: [next] } } : { events: [] }))
    const card = await fetchTeamContext(team, 'last', null, now, store, event(true))
    expect(card.nextGame?.opponentName).toBe('Wizards')
  })
})
