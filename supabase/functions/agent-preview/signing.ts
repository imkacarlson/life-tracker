// Keep the preview receipt key separate from the renderer credential.
// Rotating the renderer secret also invalidates outstanding derived receipts.
export async function signingSecret(dedicated?: string, renderer?: string) {
  if (dedicated !== undefined) return dedicated
  if (!renderer || renderer.length < 32) return ''
  const enc = new TextEncoder()
  const material = await crypto.subtle.importKey('raw', enc.encode(renderer), 'HKDF', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({
    name: 'HKDF', hash: 'SHA-256', salt: enc.encode('life-tracker/agent-preview/v1'),
    info: enc.encode('preview-receipt-only'),
  }, material, 256)
  return Array.from(new Uint8Array(bits), b => b.toString(16).padStart(2, '0')).join('')
}
