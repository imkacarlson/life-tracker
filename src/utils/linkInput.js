const KNOWN_SCHEME = /^(https?|mailto|tel|sms):/i
const EMAIL_ADDRESS = /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/

/**
 * Turn what was typed in the link box into a working link. People paste
 * "example.com", and without "https://" the browser would treat that as a page
 * inside this app. Links between pages start with "#" and are kept as they are.
 */
export function toLinkHref(text) {
  const trimmed = text.trim()
  if (!trimmed) return ''
  if (trimmed.startsWith('#') || KNOWN_SCHEME.test(trimmed)) return trimmed
  if (EMAIL_ADDRESS.test(trimmed)) return `mailto:${trimmed}`
  return `https://${trimmed}`
}
