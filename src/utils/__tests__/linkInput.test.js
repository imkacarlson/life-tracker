import { describe, expect, it } from 'vitest'
import { toLinkHref } from '../linkInput'

describe('toLinkHref', () => {
  it('adds https:// to a bare address', () => {
    expect(toLinkHref('example.com/page')).toBe('https://example.com/page')
  })

  it('keeps addresses that are already complete', () => {
    expect(toLinkHref('http://example.com')).toBe('http://example.com')
    expect(toLinkHref('HTTPS://example.com')).toBe('HTTPS://example.com')
    expect(toLinkHref('tel:+15550100')).toBe('tel:+15550100')
  })

  it('keeps links to other pages in the app', () => {
    expect(toLinkHref('#pg=abc&block=1')).toBe('#pg=abc&block=1')
  })

  it('turns an email address into a mail link', () => {
    expect(toLinkHref('sam@example.com')).toBe('mailto:sam@example.com')
  })

  it('never lets a script address through', () => {
    expect(toLinkHref('javascript:alert(1)')).toBe('https://javascript:alert(1)')
  })

  it('trims spaces and treats nothing as no link', () => {
    expect(toLinkHref('  example.com ')).toBe('https://example.com')
    expect(toLinkHref('   ')).toBe('')
  })
})
