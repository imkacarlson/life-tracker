import { describe, it, expect } from 'vitest'
import {
  pinchDistance,
  pinchMidpoint,
  clampZoom,
  zoomScrollDelta,
  MIN_ZOOM,
  MAX_ZOOM,
} from '../zoomHelpers'

describe('pinchDistance', () => {
  it('returns 0 for same point', () => {
    const t = { clientX: 100, clientY: 200 }
    expect(pinchDistance(t, t)).toBe(0)
  })

  it('calculates horizontal distance', () => {
    const a = { clientX: 0, clientY: 0 }
    const b = { clientX: 3, clientY: 4 }
    expect(pinchDistance(a, b)).toBe(5)
  })

  it('is symmetric', () => {
    const a = { clientX: 10, clientY: 20 }
    const b = { clientX: 40, clientY: 60 }
    expect(pinchDistance(a, b)).toBe(pinchDistance(b, a))
  })
})

describe('pinchMidpoint', () => {
  it('returns midpoint of two touches', () => {
    const a = { clientX: 0, clientY: 0 }
    const b = { clientX: 100, clientY: 200 }
    expect(pinchMidpoint(a, b)).toEqual({ x: 50, y: 100 })
  })

  it('is symmetric', () => {
    const a = { clientX: 30, clientY: 70 }
    const b = { clientX: 90, clientY: 10 }
    expect(pinchMidpoint(a, b)).toEqual(pinchMidpoint(b, a))
  })
})

describe('clampZoom', () => {
  it('clamps below minimum', () => {
    expect(clampZoom(0.1)).toBe(MIN_ZOOM)
  })

  it('clamps above maximum', () => {
    expect(clampZoom(5)).toBe(MAX_ZOOM)
  })

  it('passes through values in range', () => {
    expect(clampZoom(1.0)).toBe(1.0)
    expect(clampZoom(1.5)).toBe(1.5)
  })

  it('clamps exactly at boundaries', () => {
    expect(clampZoom(MIN_ZOOM)).toBe(MIN_ZOOM)
    expect(clampZoom(MAX_ZOOM)).toBe(MAX_ZOOM)
  })
})

describe('zoomScrollDelta', () => {
  it('does not scroll when the zoom is unchanged', () => {
    expect(zoomScrollDelta(-500, 300, 1, 1)).toBe(0)
  })

  it('scrolls down when zooming in, by how much the text above the pinch grew', () => {
    // 800px of content sits above the pinch; at 1.5x it is 1200px tall.
    expect(zoomScrollDelta(-500, 300, 1, 1.5)).toBe(400)
  })

  it('scrolls back up by the same amount when zooming out again', () => {
    expect(zoomScrollDelta(-900, 300, 1.5, 1)).toBeCloseTo(-400)
  })
})
