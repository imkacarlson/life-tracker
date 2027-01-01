import { describe, expect, it } from 'vitest'
import { extractAnthropicText } from './anthropicText.ts'

describe('extractAnthropicText', () => {
  it('skips a leading thinking block', () => {
    const data = {
      content: [
        { type: 'thinking', thinking: '' },
        { type: 'text', text: '{"items":[]}' },
      ],
    }
    expect(extractAnthropicText(data)).toBe('{"items":[]}')
  })

  it('joins multiple text blocks and tolerates missing content', () => {
    expect(extractAnthropicText({ content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] })).toBe('ab')
    expect(extractAnthropicText({})).toBe('')
  })
})
