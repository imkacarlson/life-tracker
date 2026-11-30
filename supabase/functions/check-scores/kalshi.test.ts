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

describe('pickOdds', () => {
  const indiana = { abbreviation: 'IU', location: 'Indiana' }

  it('rounds the price to a percent with the Playoffs label', () => {
    expect(pickOdds([nfl], 'nfl', { abbreviation: 'WSH', location: 'Washington' })).toEqual({ pct: 27, label: 'Playoffs' })
  })

  it('moves to the next round once a stage is clinched', () => {
    const stages = [
      [market('KXNCAAFPLAYOFF-26-IND', 'Indiana', '0.9900', '1.0000')],
      [market('KXNCAAFQF-27-IND', 'Indiana', '0.5000', '0.5400')],
      [market('KXNCAAFSF-27-IND', 'Indiana', '0.2100', '0.2500')],
    ]
    expect(pickOdds(stages, 'college-football', indiana)).toEqual({ pct: 52, label: 'Make QF' })
  })

  it('shows the first stage while it is still in doubt', () => {
    const stages = [[market('KXNCAAFPLAYOFF-26-IND', 'Indiana', '0.8300', '0.8400')], [], []]
    expect(pickOdds(stages, 'college-football', indiana)).toEqual({ pct: 84, label: 'Make CFP' })
  })

  it('shows 100% when clinched and the next round has no market yet', () => {
    const stages = [[market('KXNCAAFPLAYOFF-26-IND', 'Indiana', '0.9900', '1.0000')], null, null]
    expect(pickOdds(stages, 'college-football', indiana)).toEqual({ pct: 100, label: 'Make CFP' })
  })

  it('returns null for leagues without markets or when the request failed', () => {
    expect(pickOdds([nfl], 'usa.nwsl', indiana)).toBeNull()
    expect(pickOdds([null], 'nfl', { abbreviation: 'WSH', location: 'Washington' })).toBeNull()
  })
})
