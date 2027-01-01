// Newer models run adaptive thinking by default, so content[0] can be a
// `thinking` block. Join the text blocks instead of trusting position.
export function extractAnthropicText(data: { content?: Array<{ type?: string; text?: string }> }): string {
  return (data.content ?? [])
    .filter((block) => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('')
}
