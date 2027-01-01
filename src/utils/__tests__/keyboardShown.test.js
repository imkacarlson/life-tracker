import { describe, it, expect } from 'vitest'
import { createKeyboardDetector, isKeyboardShown } from '../keyboardShown'

// A phone-sized window whose size can be changed like a real one.
function makeWindow({ width = 411, height = 800 } = {}) {
  let onResize = null
  const win = {
    innerWidth: width,
    visualViewport: {
      height,
      scale: 1,
      addEventListener: (_type, fn) => { onResize = fn },
    },
    resize({ width: nextWidth = win.innerWidth, height: nextHeight, scale = 1 }) {
      win.innerWidth = nextWidth
      win.visualViewport.height = nextHeight
      win.visualViewport.scale = scale
      onResize()
    },
  }
  return win
}

describe('createKeyboardDetector', () => {
  it('reports the keyboard opening and closing', () => {
    const win = makeWindow()
    const isShown = createKeyboardDetector(win)
    expect(isShown()).toBe(false)

    win.resize({ height: 450 })
    expect(isShown()).toBe(true)

    win.resize({ height: 800 })
    expect(isShown()).toBe(false)
  })

  it('ignores the address bar sliding in and out', () => {
    const win = makeWindow({ height: 765 })
    const isShown = createKeyboardDetector(win)
    win.resize({ height: 821 })
    win.resize({ height: 765 })
    expect(isShown()).toBe(false)
  })

  it('still works when the page grows after startup', () => {
    const win = makeWindow({ height: 765 })
    const isShown = createKeyboardDetector(win)
    win.resize({ height: 821 })
    win.resize({ height: 500 })
    expect(isShown()).toBe(true)
  })

  it('does not mistake turning the phone for the keyboard', () => {
    const win = makeWindow()
    const isShown = createKeyboardDetector(win)
    win.resize({ width: 800, height: 411 })
    expect(isShown()).toBe(false)
  })

  it('does not mistake pinch-zoom for the keyboard', () => {
    const win = makeWindow()
    const isShown = createKeyboardDetector(win)
    win.resize({ height: 400, scale: 2 })
    expect(isShown()).toBe(false)
  })
})

describe('isKeyboardShown', () => {
  it('is false where there is no browser window', () => {
    expect(isKeyboardShown()).toBe(false)
  })
})
