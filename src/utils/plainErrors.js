import { isTransientSupabaseError } from './supabaseRetry'

// Signing in or out while the server is down. Its message is no use to anyone.
const isAuthOutage = (error) => error?.name === 'AuthRetryableFetchError'

/**
 * Turn a failed request into a sentence worth reading.
 *
 * @param {string} what - what didn't work, e.g. "Couldn't rename the section"
 * @param {{ message?: string } | string | null} [error]
 */
export function describeError(what, error) {
  // The browser's own wording for "no connection" is "Failed to fetch".
  if (isTransientSupabaseError(error) || isAuthOutage(error)) {
    return `${what}. Check your connection and try again.`
  }
  const detail = typeof error === 'string' ? error : error?.message
  return detail ? `${what}: ${detail}` : `${what}. Please try again.`
}
