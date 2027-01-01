import { describe, it, expect } from 'vitest'
import {
  DESKTOP_GROUPS,
  PHONE_TOOLS,
  PHONE_TRAY_TOOLS,
  TOOL_DEFINITIONS,
} from '../toolRegistry'

const desktopTools = DESKTOP_GROUPS.flatMap((group) => group.tools)
const phoneTools = [...PHONE_TOOLS, ...PHONE_TRAY_TOOLS]

describe('toolbar tool registry', () => {
  it('only lays out tools that exist', () => {
    for (const id of [...desktopTools, ...phoneTools]) {
      expect(typeof TOOL_DEFINITIONS[id]?.Component, `missing tool "${id}"`).toBe('function')
    }
  })

  it('shows each tool once per layout', () => {
    expect(new Set(desktopTools).size).toBe(desktopTools.length)
    expect(new Set(phoneTools).size).toBe(phoneTools.length)
  })

  it('puts every tool in the desktop toolbar', () => {
    expect([...desktopTools].sort()).toEqual(Object.keys(TOOL_DEFINITIONS).sort())
  })

  it('only leaves out of the phone toolbar what its picker button covers', () => {
    const missing = Object.keys(TOOL_DEFINITIONS).filter((id) => !phoneTools.includes(id))
    expect(missing.sort()).toEqual(['aiDaily', 'shading'])
  })

  it('leaves room for the expand button in the phone row of eight', () => {
    expect(PHONE_TOOLS).toHaveLength(7)
  })
})
