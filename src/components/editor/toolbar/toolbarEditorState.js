import { redoDepth, undoDepth } from '@tiptap/pm/history'
import {
  isMarkActiveForBlockToggle,
  isMarkActiveForToggle,
} from '../../../utils/smartMark'

const isBlockMarkActive = (editor, markName) => {
  const markType = editor?.schema?.marks?.[markName]
  return markType ? isMarkActiveForBlockToggle(editor.state, markType) : false
}

const isToggleMarkActive = (editor, markName) => {
  const markType = editor?.schema?.marks?.[markName]
  return markType ? isMarkActiveForToggle(editor.state, markType) : false
}

export const isInTable = (editor) => Boolean(editor?.isActive('table'))
export const canUndo = (editor) => Boolean(editor?.state) && undoDepth(editor.state) > 0
export const canRedo = (editor) => Boolean(editor?.state) && redoDepth(editor.state) > 0

/**
 * Capture editor state used by tools that rely on the parent toolbar refresh.
 * Tiptap evaluates this after every transaction, but its deep-equality check
 * re-renders the toolbar only when one of these values actually changes.
 */
export function getToolbarEditorState(editor) {
  if (!editor) {
    return {
      bold: false,
      italic: false,
      underline: false,
      highlight: false,
      strike: false,
      heading1: false,
      heading2: false,
      bulletList: false,
      orderedList: false,
      taskList: false,
      link: false,
      cellShading: null,
      inTable: false,
      canUndo: false,
      canRedo: false,
    }
  }

  return {
    bold: isBlockMarkActive(editor, 'bold'),
    italic: isBlockMarkActive(editor, 'italic'),
    underline: isBlockMarkActive(editor, 'underline'),
    highlight: isToggleMarkActive(editor, 'highlight'),
    strike: editor.isActive('strike'),
    heading1: editor.isActive('heading', { level: 1 }),
    heading2: editor.isActive('heading', { level: 2 }),
    bulletList: editor.isActive('bulletList'),
    orderedList: editor.isActive('orderedList'),
    taskList: editor.isActive('taskList'),
    link: editor.isActive('link'),
    cellShading:
      editor.getAttributes('tableHeader')?.backgroundColor ||
      editor.getAttributes('tableCell')?.backgroundColor ||
      null,
    inTable: isInTable(editor),
    canUndo: canUndo(editor),
    canRedo: canRedo(editor),
  }
}

export const selectToolbarEditorState = ({ editor }) => getToolbarEditorState(editor)
