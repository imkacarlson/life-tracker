import { describe, expect, it } from 'vitest'

import { findTeamMarket, marketProbability, pickOdds } from './kalshi.ts'

// Shapes mirror Kalshi's /markets response captured 2026-11-29, trimmed to the
// fields the parser reads.
const market = (ticker: string, sub: string, bid: string, ask: string, last = ask) => ({
  ticker,
  yes_sub_title: sub,
  yes_bid: null,
  yes_ask: null,
  last_price: null,
  yes_bid_dollars: bid,
  yes_ask_dollars: ask,
  last_price_dollars: last,
})

const nfl = [
  market('KXNFLPLAYOFF-27-NYG', 'New York G', '0.7800', '0.8000'),
  market('KXNFLPLAYOFF-27-WAS', 'Washington', '0.2600', '0.2700'),
  market('KXNFLPLAYOFF-27-JAC', 'Jacksonville', '0.4000', '0.4200'),
]

describe('marketProbability', () => {
  it('uses the bid/ask midpoint when the spread is tight', () => {
    expect(marketProbability(nfl[1])).toBeCloseTo(0.265)
  })

  it('falls back to the last trade when the spread is wide', () => {
    expect(marketProbability(market('X-1-A', 'A', '0.10', '0.60', '0.30'))).toBe(0.3)
  })

  it('reads the old integer-cents fields too', () => {
    expect(marketProbability({ yes_bid: 40, yes_ask: 44 })).toBeCloseTo(0.42)
  })

  it('returns null with no quotes', () => {
    expect(marketProbability({})).toBeNull()
  })
})

describe('findTeamMarket', () => {
  it('maps ESPN abbreviations that differ from Kalshi tickers', () => {
    expect(findTeamMarket(nfl, 'nfl', { abbreviation: 'WSH', location: 'Washington' })?.ticker).toBe('KXNFLPLAYOFF-27-WAS')
    expect(findTeamMarket(nfl, 'nfl', { abbreviation: 'JAX', location: 'Jacksonville' })?.ticker).toBe('KXNFLPLAYOFF-27-JAC')
  })

  it('matches college teams by name, not abbreviation', () => {
    const cfp = [
      market('KXNCAAFPLAYOFF-26-WASH', 'Washington', '0.0000', '0.0100'),
      market('KXNCAAFPLAYOFF-26-IND', 'Indiana', '0.8300', '0.8400'),
    ]
    expect(findTeamMarket(cfp, 'college-football', { abbreviation: 'IU', location: 'Indiana' })?.ticker).toBe('KXNCAAFPLAYOFF-26-IND')
  })

  it('returns undefined for a missing team or a bad payload', () => {
    expect(findTeamMarket(nfl, 'nfl', { abbreviation: 'DAL', location: 'Dallas' })).toBeUndefined()
    expect(findTeamMarket(null, 'nfl', { abbreviation: 'WSH', location: null })).toBeUndefined()
  })
})

/** A stage loader over saved payloads that records which stages were requested. */
function loader(stages: (unknown | null)[]) {
  const calls: number[] = []
  const load = async (i: number) => {
    calls.push(i)
    return stages[i] ?? null
  }
  return { load, calls }
}

describe('pickOdds', () => {
  const indiana = { abbreviation: 'IU', location: 'Indiana' }
  const was = { abbreviation: 'WSH', location: 'Washington' }

  it('rounds the price to a percent with the Playoffs label', async () => {
    expect(await pickOdds('nfl', was, loader([nfl]).load)).toEqual({ pct: 27, label: 'Playoffs' })
  })

  it('makes one request when the first round is still in doubt', async () => {
    const l = loader([[market('KXNCAAFPLAYOFF-26-IND', 'Indiana', '0.8300', '0.8400')], [], []])
    expect(await pickOdds('college-football', indiana, l.load)).toEqual({ pct: 84, label: 'Make CFP' })
    expect(l.calls).toEqual([0])
  })

  it('only looks at the next round once the current one is clinched', async () => {
    const l = loader([
      [market('KXNCAAFPLAYOFF-26-IND', 'Indiana', '0.9900', '1.0000')],
      [market('KXNCAAFQF-27-IND', 'Indiana', '0.5000', '0.5400')],
      [market('KXNCAAFSF-27-IND', 'Indiana', '0.2100', '0.2500')],
    ])
    expect(await pickOdds('college-football', indiana, l.load)).toEqual({ pct: 52, label: 'Make QF' })
    expect(l.calls).toEqual([0, 1])
  })

  it('moves past a round whose market has already settled', async () => {
    // Settled markets drop out of status=open, so Indiana is missing from stage 0.
    const l = loader([[], [market('KXNCAAFQF-27-IND', 'Indiana', '0.5000', '0.5400')], []])
    expect(await pickOdds('college-football', indiana, l.load)).toEqual({ pct: 52, label: 'Make QF' })
  })

  it('shows 100% when clinched and the next round has no market yet', async () => {
    const l = loader([[market('KXNCAAFPLAYOFF-26-IND', 'Indiana', '0.9900', '1.0000')], [], []])
    expect(await pickOdds('college-football', indiana, l.load)).toEqual({ pct: 100, label: 'Make CFP' })
  })

  it('stops at a failed request instead of trying later rounds', async () => {
    const l = loader([null, [market('KXNCAAFQF-27-IND', 'Indiana', '0.5000', '0.5400')], []])
    expect(await pickOdds('college-football', indiana, l.load)).toBeNull()
    expect(l.calls).toEqual([0])
  })

  it('returns null for leagues without markets', async () => {
    const l = loader([nfl])
    expect(await pickOdds('usa.nwsl', indiana, l.load)).toBeNull()
    expect(l.calls).toEqual([])
  })
})
