import { describe, expect, it } from 'vitest'
import { describeError } from '../plainErrors'

describe('describeError', () => {
  it('blames the connection when the request never got out', () => {
    expect(describeError("Couldn't save", new TypeError('Failed to fetch'))).toBe(
      "Couldn't save. Check your connection and try again.",
    )
  })

  it('words it the same when signing out fails because the server is down', () => {
    expect(describeError("Couldn't sign out", { name: 'AuthRetryableFetchError', message: '{}' })).toBe(
      "Couldn't sign out. Check your connection and try again.",
    )
  })

  it('passes on what the server said', () => {
    expect(describeError("Couldn't save", { message: 'title is too long' })).toBe(
      "Couldn't save: title is too long",
    )
  })

  it('still reads well when there is no detail', () => {
    expect(describeError("Couldn't save", null)).toBe("Couldn't save. Please try again.")
  })
})
