type Mark = { type: string; attrs?: { href?: string } }
export type Node = {
  type: string
  text?: string
  attrs?: { id?: string; checked?: boolean }
  marks?: Mark[]
  content?: Node[]
}

export const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i

// Project only visible text and useful semantics. Never forward arbitrary
// attributes, embeds, storage paths, signed URLs, or external link targets.
export function readBlocks(doc: Node) {
  const blocks: Array<{
    id: string | null; type: string; depth: number; text: string; crossed_off: boolean
    checked?: boolean; struck_parts?: string[]; highlights?: string[]; references?: string[]; bold?: boolean
  }> = []
  function visit(node: Node, depth: number, checked?: boolean) {
    const children = node.content ?? []
    if (['heading', 'paragraph', 'codeBlock'].includes(node.type)) {
      const runs = children.filter(child => child.type === 'text' && child.text?.trim())
      const has = (run: Node, mark: string) => run.marks?.some(m => m.type === mark)
      const text = children.map(child => {
        if (child.type === 'hardBreak') return '\n'
        return child.type === 'text' ? child.text : ''
      }).join('')
      if (!text.trim()) return

      const references = new Set<string>()
      for (const run of runs) {
        for (const mark of run.marks ?? []) {
          const href = mark.attrs?.href
          if (mark.type !== 'link' || !href?.startsWith('#')) continue
          const block = new URLSearchParams(href.slice(1)).get('block')
          if (block && UUID.test(block)) references.add(block)
        }
      }
      const highlights = runs.filter(r => has(r, 'highlight')).map(r => r.text ?? '')
      const struck = runs.filter(r => has(r, 'strike'))
      const id = node.attrs?.id
      blocks.push({
        id: id && UUID.test(id) ? id : null,
        type: node.type, depth, text,
        crossed_off: runs.length > 0 && struck.length === runs.length,
        checked,
        ...(struck.length && struck.length < runs.length && { struck_parts: struck.map(r => r.text ?? '') }),
        ...(highlights.length && { highlights }),
        ...(references.size && { references: [...references] }),
        ...(runs.length && runs.every(r => has(r, 'bold')) && { bold: true }),
      })
      return
    }
    for (const child of children) {
      const list = ['bulletList', 'orderedList', 'taskList'].includes(node.type)
      visit(child, depth + Number(list), node.type === 'taskItem' ? node.attrs?.checked : undefined)
    }
  }
  visit(doc, 0)
  return blocks
}
