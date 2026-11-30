// Playoff odds from Kalshi's prediction markets.
//
// Kalshi's market data API is public (no key) and has one yes/no market per
// team for "makes the playoffs", plus round-by-round markets for the College
// Football Playoff. A market's price in dollars is the crowd's probability, so
// 0.27 means 27%. This replaces Gemini's odds when a market exists; Gemini
// stays as the fallback for leagues Kalshi does not cover (NWSL, college
// basketball) and for when Kalshi is down.
//
// Verified 2026-11-29: KXNFLPLAYOFF-27-WAS, KXNHLPLAYOFF-27-WSH,
// KXNCAAFPLAYOFF-26-IND, KXNCAAFQF-27-IND all open with live prices.
//
// The parser is pure (plain JSON in, plain objects out) so it can be unit
// tested with saved payloads.
//
// HOUSE RULE: zero jsr:/npm:/https:// imports, zero top-level `Deno.*`.

const KALSHI_API = 'https://api.elections.kalshi.com/trade-api/v2'

/** Same cap as the ESPN card requests; these run in parallel with them. */
const KALSHI_FETCH_TIMEOUT_MS = 5_000

/** At or above this a team has effectively clinched the stage. */
const CLINCHED = 0.99

/** Wider than this and the bid/ask midpoint is a guess; use the last trade. */
const MAX_SPREAD = 0.15

type Stage = {
  series: string
  /** Tile label for this stage. */
  label: string
}

/**
 * Each league's stages, earliest first. The card shows the first stage the
 * team has not clinched, so once Indiana is in the CFP the tile moves on to
 * "Make QF". Leagues missing here have no Kalshi odds.
 */
export const KALSHI_STAGES: Record<string, Stage[]> = {
  nfl: [{ series: 'KXNFLPLAYOFF', label: 'Playoffs' }],
  nba: [{ series: 'KXNBAPLAYOFF', label: 'Playoffs' }],
  nhl: [{ series: 'KXNHLPLAYOFF', label: 'Playoffs' }],
  mlb: [{ series: 'KXMLBPLAYOFFS', label: 'Playoffs' }],
  'college-football': [
    { series: 'KXNCAAFPLAYOFF', label: 'Make CFP' },
    { series: 'KXNCAAFQF', label: 'Make QF' },
    { series: 'KXNCAAFSF', label: 'Make semis' },
  ],
}

/**
 * ESPN abbreviation → Kalshi ticker suffix, where they differ. Kalshi's
 * suffixes are mostly ESPN's; these are the pro mismatches found 2026-11-29.
 * College teams are matched by name instead (ESPN "IU" vs Kalshi "IND").
 */
const ABBR_ALIASES: Record<string, Record<string, string>> = {
  nfl: { WSH: 'WAS', JAX: 'JAC' },
  nba: { WSH: 'WAS', GS: 'GSW', NO: 'NOP', NY: 'NYK', SA: 'SAS', UTAH: 'UTA' },
  nhl: { UTAH: 'UTA' },
  mlb: { CHW: 'CWS', ARI: 'AZ' },
}

export type TeamKey = {
  /** ESPN's abbreviation, e.g. "WSH". */
  abbreviation: string | null
  /** ESPN's location, e.g. "Indiana". Used for college. */
  location: string | null
}

export type MarketOdds = {
  pct: number
  label: string
}

const dollars = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : parseFloat(String(v))
  return Number.isFinite(n) ? n : null
}

/** Probability 0–1 from a market's quotes, or null when it has none. */
export function marketProbability(m: any): number | null {
  // Kalshi moved to *_dollars strings; the old integer-cents fields are null now.
  const bid = dollars(m?.yes_bid_dollars) ?? (dollars(m?.yes_bid) !== null ? dollars(m.yes_bid)! / 100 : null)
  const ask = dollars(m?.yes_ask_dollars) ?? (dollars(m?.yes_ask) !== null ? dollars(m.yes_ask)! / 100 : null)
  const last =
    dollars(m?.last_price_dollars) ?? (dollars(m?.last_price) !== null ? dollars(m.last_price)! / 100 : null)

  if (bid !== null && ask !== null && ask > 0 && ask - bid <= MAX_SPREAD) return (bid + ask) / 2
  if (last !== null && last > 0) return last
  if (bid !== null && ask !== null && ask > 0) return (bid + ask) / 2
  return null
}

/** This team's market in one series' open markets, or undefined. */
export function findTeamMarket(markets: unknown, league: string, team: TeamKey): any {
  if (!Array.isArray(markets)) return undefined
  const isCollege = !(league in ABBR_ALIASES)

  if (!isCollege && team.abbreviation) {
    const suffix = ABBR_ALIASES[league]?.[team.abbreviation] ?? team.abbreviation
    const bySuffix = markets.find((m: any) => String(m?.ticker ?? '').split('-').pop() === suffix)
    if (bySuffix) return bySuffix
  }
  if (team.location) {
    return markets.find((m: any) => m?.yes_sub_title === team.location)
  }
  return undefined
}

/** Loads one stage's open markets by its index in KALSHI_STAGES. Null on failure. */
export type StageLoader = (stageIndex: number) => Promise<unknown | null>

/**
 * The odds for the next round the team has not clinched. Stages are fetched
 * one at a time and the search stops at the first one still in doubt, so on
 * most days this is a single request. Later rounds are only looked at once
 * the earlier one is locked up (99%+) or already settled.
 *
 * A team with no open market in a stage (the market settled, or it is not
 * listed yet) moves on to the next stage. If every stage is clinched, the
 * last clinched one shows at 100%.
 */
export async function pickOdds(
  league: string,
  team: TeamKey,
  loadStage: StageLoader,
): Promise<MarketOdds | null> {
  const stages = KALSHI_STAGES[league]
  if (!stages) return null

  let clinchedLabel: string | null = null
  for (let i = 0; i < stages.length; i++) {
    const markets = await loadStage(i)
    // A failed request: stop rather than keep hitting Kalshi.
    if (markets === null) break
    const market = findTeamMarket(markets, league, team)
    const p = market ? marketProbability(market) : null
    if (p === null) continue
    if (p >= CLINCHED) {
      clinchedLabel = stages[i].label
      continue
    }
    return { pct: Math.round(p * 100), label: stages[i].label }
  }
  return clinchedLabel ? { pct: 100, label: clinchedLabel } : null
}

async function getOpenMarkets(series: string): Promise<unknown | null> {
  const url = `${KALSHI_API}/markets?series_ticker=${encodeURIComponent(series)}&status=open&limit=200`
  try {
    const resp = await fetch(url, {
      headers: { 'Accept': 'application/json' },
      signal: AbortSignal.timeout(KALSHI_FETCH_TIMEOUT_MS),
    })
    if (!resp.ok) {
      await resp.text().catch(() => '')
      console.error(`Kalshi ${resp.status} for ${series}`)
      return null
    }
    const json: any = await resp.json()
    return json?.markets ?? null
  } catch (err) {
    console.error(`Kalshi request failed for ${series}:`, err)
    return null
  }
}

/**
 * Start a league's odds lookup. The first stage's request goes out now, so it
 * runs in parallel with the ESPN requests; call the returned function once the
 * team's ESPN abbreviation and location are known. Null for leagues Kalshi
 * does not cover. Never throws.
 */
export function startOddsLookup(league: string): ((team: TeamKey) => Promise<MarketOdds | null>) | null {
  const stages = KALSHI_STAGES[league]
  if (!stages) return null
  const first = getOpenMarkets(stages[0].series)
  return (team) =>
    pickOdds(league, team, (i) => (i === 0 ? first : getOpenMarkets(stages[i].series)))
}
