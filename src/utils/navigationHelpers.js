import { scrollElementIntoViewWithToolbar } from './scrollIntoViewWithToolbar'
import { DEEP_LINK_SELECTION_ACTIVE_CLASS } from './deepLinkSelection'

// App.jsx registers a function that gives the editor a real text selection on the
// landed block. navigationHelpers stays DOM-pure; the applier owns the editor.
let deepLinkSelectionApplier = null

export const registerDeepLinkSelectionApplier = (fn) => {
  deepLinkSelectionApplier = typeof fn === 'function' ? fn : null
}

export const buildHash = ({ notebookId, sectionId, pageId, blockId }) => {
  const params = new URLSearchParams()
  if (notebookId) params.set('nb', notebookId)
  if (sectionId) params.set('sec', sectionId)
  if (pageId) params.set('pg', pageId)
  if (blockId) params.set('block', blockId)
  if (!params.size) return ''
  return `#${params.toString()}`
}

export const parseDeepLink = (hash) => {
  if (!hash || !hash.startsWith('#')) return null
  if (!hash.startsWith('#pg=') && !hash.startsWith('#sec=') && !hash.startsWith('#nb=')) {
    return null
  }
  const params = new URLSearchParams(hash.slice(1))
  const notebookId = params.get('nb')
  const sectionId = params.get('sec')
  const pageId = params.get('pg')
  if (!notebookId && !sectionId && !pageId) return null
  return {
    notebookId,
    sectionId,
    pageId,
    blockId: params.get('block'),
  }
}

export const updateHash = (hash, mode = 'replace') => {
  if (!hash || !hash.startsWith('#')) return
  if (window.location.hash === hash) return
  if (mode === 'push') {
    window.location.hash = hash
    return
  }
  window.history.replaceState(null, '', hash)
}

const DEEP_LINK_TARGET_CLASS = 'deep-link-target'
const DEEP_LINK_TARGET_STYLE_ID = 'deep-link-target-style'
let activeDeepLinkBlockId = null
let lastJumpLanded = false

const clearDeepLinkHighlightInDocument = () => {
  document.querySelectorAll(`.${DEEP_LINK_TARGET_CLASS}`).forEach((node) => {
    node.classList.remove(DEEP_LINK_TARGET_CLASS)
  })
}

const escapeCssAttributeValue = (value) =>
  value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')

const applyDeepLinkHighlightStyle = (blockId) => {
  if (!document?.head) return
  let styleNode = document.getElementById(DEEP_LINK_TARGET_STYLE_ID)
  if (!(styleNode instanceof HTMLStyleElement)) {
    styleNode = document.createElement('style')
    styleNode.id = DEEP_LINK_TARGET_STYLE_ID
    document.head.appendChild(styleNode)
  }
  const safeBlockId = escapeCssAttributeValue(blockId)
  styleNode.textContent = `
.editor-shell .ProseMirror [id="${safeBlockId}"] {
  background: rgba(250, 204, 21, 0.22);
  outline: 2px solid rgba(245, 158, 11, 0.85);
  outline-offset: 2px;
  border-radius: 8px;
}
`
}

const clearDeepLinkHighlightStyle = () => {
  const styleNode = document.getElementById(DEEP_LINK_TARGET_STYLE_ID)
  if (!(styleNode instanceof HTMLStyleElement)) return
  styleNode.textContent = ''
}

const applyDeepLinkHighlight = (blockId) => {
  applyDeepLinkHighlightStyle(blockId)
  const target = document.getElementById(blockId)
  if (!target) return null
  clearDeepLinkHighlightInDocument()
  target.classList.add(DEEP_LINK_TARGET_CLASS)
  return target
}

const scrollDeepLinkTargetIntoView = (target) => {
  const container = target.closest?.('.editor-panel') ?? null
  const toolbarEl = container?.querySelector?.('.toolbar') ?? document.querySelector('.toolbar')
  scrollElementIntoViewWithToolbar({
    element: target,
    container,
    toolbarEl,
    padding: 24,
  })
}

const clearDeepLinkSelectionActiveClass = () => {
  document.querySelectorAll(`.${DEEP_LINK_SELECTION_ACTIVE_CLASS}`).forEach((node) => {
    node.classList.remove(DEEP_LINK_SELECTION_ACTIVE_CLASS)
  })
}

export const clearDeepLinkHighlight = () => {
  activeDeepLinkBlockId = null
  clearDeepLinkHighlightInDocument()
  clearDeepLinkHighlightStyle()
  clearDeepLinkSelectionActiveClass()
}

const landOnBlock = (blockId) => {
  const target = applyDeepLinkHighlight(blockId)
  if (!target) return false

  activeDeepLinkBlockId = blockId
  // Arm the block as a real text selection so toolbar toggles, copy/paste, and
  // shortcuts act on it. Runs once per landing (the retry refreshes below call
  // applyDeepLinkHighlight directly, not landOnBlock).
  deepLinkSelectionApplier?.(blockId)
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      scrollDeepLinkTargetIntoView(target)
    })
  })
  ;[80, 200, 400].forEach((delay) => {
    setTimeout(() => {
      if (activeDeepLinkBlockId !== blockId) return
      const refreshed = applyDeepLinkHighlight(blockId)
      if (!refreshed) return
      if (delay <= 200) {
        scrollDeepLinkTargetIntoView(refreshed)
      }
    }, delay)
  })
  return true
}

/**
 * Scroll to a block and highlight it. The page may still be drawing, so keep
 * looking for half a second.
 *
 * @returns {Promise<boolean>} false if the block isn't on the page
 */
export const scrollToBlock = async (blockId) => {
  lastJumpLanded = false
  let landed = landOnBlock(blockId)
  for (let attempt = 0; attempt < 10 && !landed; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 50))
    landed = landOnBlock(blockId)
  }
  if (landed) lastJumpLanded = true
  return landed
}

/** Whether the last jump found its block, rather than one that was deleted. */
export const didLastJumpLand = () => lastJumpLanded
