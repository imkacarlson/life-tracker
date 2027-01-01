import {
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
  getAccessTokenSync,
  supabase,
} from './supabase'

// The browser refuses to send more than 64 KB this way.
const KEEPALIVE_MAX_BYTES = 50_000

/**
 * Save changes to your settings row. Sent as a keepalive request, which still
 * goes through if the app is closed or reloaded straight afterwards. Falls back
 * to the normal client when that isn't possible.
 *
 * @returns {Promise<{ error: Error | null }>}
 */
export const persistSettings = async (settingsId, changes) => {
  const payload = { ...changes, updated_at: new Date().toISOString() }
  const body = JSON.stringify(payload)
  const token = getAccessTokenSync()

  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !token || new Blob([body]).size > KEEPALIVE_MAX_BYTES) {
    const { error } = await supabase.from('settings').update(payload).eq('id', settingsId)
    return { error }
  }

  const url = `${SUPABASE_URL}/rest/v1/settings?id=eq.${encodeURIComponent(settingsId)}`

  try {
    const response = await fetch(url, {
      method: 'PATCH',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${token}`,
        Prefer: 'return=minimal',
      },
      body,
    })

    if (response.ok) return { error: null }

    const detail = await response.json().catch(() => null)
    return { error: new Error(detail?.message ?? `Settings update failed (${response.status})`) }
  } catch (error) {
    return { error: error instanceof Error ? error : new Error('Settings update failed') }
  }
}
