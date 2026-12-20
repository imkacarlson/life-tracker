import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2'

// Edge workers are short-lived. Store one replaceable entry per resource, with
// the exact URL as a freshness check so yesterday's date can never roll over.
export function createEspnCache(db: SupabaseClient) {
  return {
    async read(key: string, url: string): Promise<any | null> {
      try {
        const { data, error } = await db.from('sports_espn_cache')
          .select('payload').eq('key', key).eq('url', url)
          .gt('expires_at', new Date().toISOString()).abortSignal(AbortSignal.timeout(1500)).maybeSingle()
        if (error) throw error
        return data?.payload ?? null
      } catch {
        console.warn('ESPN cache read failed', key)
        return null
      }
    },
    async write(key: string, url: string, payload: unknown, minutes: number) {
      try {
        if (JSON.stringify(payload).length > 512_000) return
        const { error } = await db.from('sports_espn_cache').upsert({
          key, url, payload, expires_at: new Date(Date.now() + minutes * 60000).toISOString(),
        }).abortSignal(AbortSignal.timeout(1500))
        if (error) throw error
      } catch {
        // A cache outage must never turn a successful fetch into a failed poll.
        console.warn('ESPN cache write failed', key)
      }
    },
  }
}

export type EspnCache = ReturnType<typeof createEspnCache>
