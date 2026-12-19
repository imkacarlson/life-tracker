export type Node = {
  type: string
  text?: string
  attrs?: { id?: string; checked?: boolean; backgroundColor?: string }
  marks?: Array<{ type: string; attrs?: { href?: string } }>
  content?: Node[]
}

export const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
export type Operation = 'me' | 'list' | 'read' | 'search'
export type Page = { id: string; title: string; updated_at: string; content: Node | null }
export type FetchPages = (hash: string, operation: Operation, pageId: string | null) =>
  Promise<{ status: number; pages?: Page[] }>

export async function readerHash(req: Request) {
  const auth = req.headers.get('authorization')
  const key = auth?.match(/^Bearer (ltr_[0-9a-f]{64})$/)?.[1]
  if (!key) return null
  const buffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
  return Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('')
}
