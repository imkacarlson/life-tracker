import { afterEach, expect, it, vi } from 'vitest'
import { readToolbarGeometry, watchToolbarViewport } from '../toolbarViewport'
import { computeToolbarTransform } from '../../hooks/useMobileToolbarTransform'

function setup() {
  vi.useFakeTimers()
  const win = new EventTarget()
  win.document = Object.assign(new EventTarget(), { documentElement: { clientHeight: 765 } })
  win.visualViewport = Object.assign(new EventTarget(), { height: 765, offsetTop: 0, scale: 1 })
  const measure = vi.fn(() => computeToolbarTransform(win.visualViewport, win.document.documentElement.clientHeight))
  const stop = watchToolbarViewport(win, measure)
  vi.advanceTimersByTime(1000)
  measure.mockClear()
  return { win, measure, stop }
}

afterEach(() => vi.useRealTimers())

it('recovers when the last keyboard resize arrives before the final height', () => {
  const { win, measure, stop } = setup()
  win.document.dispatchEvent(new Event('focusin'))
  win.visualViewport.dispatchEvent(new Event('resize'))
  vi.advanceTimersByTime(300)
  win.visualViewport.height = 465
  vi.advanceTimersByTime(250)
  expect(measure).toHaveLastReturnedWith('translate(0px, -300px) scale(1)')
  win.document.dispatchEvent(new Event('focusout'))
  win.visualViewport.height = 765
  vi.advanceTimersByTime(550)
  expect(measure).toHaveLastReturnedWith('translate(0px, 0px) scale(1)')
  stop()
})

it('remeasures layout-only changes and restores after backgrounding', () => {
  const { win, measure, stop } = setup()
  win.document.documentElement.clientHeight = 821
  win.dispatchEvent(new Event('resize'))
  expect(measure).toHaveLastReturnedWith('translate(0px, -56px) scale(1)')
  win.visualViewport.height = 821
  win.document.dispatchEvent(new Event('visibilitychange'))
  expect(measure).toHaveLastReturnedWith('translate(0px, 0px) scale(1)')
  stop()
})

it('cancels pending measurements and listeners on unmount', () => {
  const { win, measure, stop } = setup()
  win.document.dispatchEvent(new Event('focusin'))
  stop()
  measure.mockClear()
  win.dispatchEvent(new Event('pageshow'))
  win.visualViewport.dispatchEvent(new Event('scroll'))
  win.document.dispatchEvent(new Event('focusout'))
  vi.runAllTimers()
  expect(measure).not.toHaveBeenCalled()
})

it('snapshots the actual toolbar bounds before the keyboard closes', () => {
  const { win, stop } = setup()
  win.document.querySelector = () => null
  expect(readToolbarGeometry(win)).toBeNull()
  win.document.querySelector = () => ({ getBoundingClientRect: () => ({ top: 710, bottom: 765 }) })
  win.visualViewport.height = 465
  const snapshot = readToolbarGeometry(win)
  win.visualViewport.height = 765
  expect(snapshot.toolbar_bottom - snapshot.visible_height - snapshot.visible_top).toBe(300)
  stop()
})
