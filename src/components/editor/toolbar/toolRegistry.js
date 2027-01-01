// Toolbar tool registry. Imports the tool components from the themed `tools/*`
// files and maps them to stable ids, then lays them out for desktop and phone.
// This module exports only config objects (no components), so it never trips
// react-refresh/only-export-components.

import {
  BoldTool, ItalicTool, UnderlineTool, StrikeTool,
  H1Tool, H2Tool, HighlightTool, HighlightColorTool,
} from './tools/textTools'
import {
  BulletListTool, OrderedListTool, TaskListTool, OutdentTool, IndentTool,
} from './tools/listTools'
import {
  LinkTool, ImageTool, TableTool, ShadingTool, ShadingColorTool,
} from './tools/insertTools'
import { UndoTool, RedoTool, ExportTool } from './tools/historyTools'
import { AiDailyTool, AiDailyDateTool } from './tools/aiTools'
import { FindTool, MoreTool } from './tools/utilityTools'

// --- Registry -------------------------------------------------------------

export const TOOL_DEFINITIONS = {
  bold:        { Component: BoldTool },
  italic:      { Component: ItalicTool },
  underline:   { Component: UnderlineTool },
  strike:      { Component: StrikeTool },
  h1:          { Component: H1Tool },
  h2:          { Component: H2Tool },
  bulletList:  { Component: BulletListTool },
  orderedList: { Component: OrderedListTool },
  taskList:    { Component: TaskListTool },
  outdent:     { Component: OutdentTool },
  indent:      { Component: IndentTool },
  link:        { Component: LinkTool },
  highlight:   { Component: HighlightTool },
  highlightColor: { Component: HighlightColorTool },
  image:       { Component: ImageTool },
  table:       { Component: TableTool },
  shading:     { Component: ShadingTool },
  shadingColor: { Component: ShadingColorTool },
  undo:        { Component: UndoTool },
  redo:        { Component: RedoTool },
  export:      { Component: ExportTool },
  aiDaily:     { Component: AiDailyTool },
  aiDailyDate: { Component: AiDailyDateTool },
  find:        { Component: FindTool },
  more:        { Component: MoreTool },
}

// --- Phone layout ---------------------------------------------------------
// One row that is always there, and a tray above it with everything else. Both
// share the same columns, so the buttons line up.

export const PHONE_TOOLS = ['bold', 'strike', 'highlight', 'bulletList', 'outdent', 'indent', 'undo']

export const PHONE_TRAY_TOOLS = [
  'italic', 'underline', 'h1', 'h2', 'orderedList', 'taskList', 'link', 'redo',
  'highlightColor', 'image', 'table', 'find', 'export', 'aiDailyDate', 'more',
  // Only there while the cursor is in a table.
  'shadingColor',
]

// --- Desktop layout -------------------------------------------------------

// Tools that belong together, with a thin line between groups.
export const DESKTOP_GROUPS = [
  { id: 'history', tools: ['undo', 'redo'] },
  { id: 'text', tools: ['bold', 'italic', 'underline', 'strike', 'highlight', 'highlightColor'] },
  { id: 'headings', tools: ['h1', 'h2'] },
  { id: 'lists', tools: ['bulletList', 'orderedList', 'taskList', 'outdent', 'indent'] },
  { id: 'insert', tools: ['link', 'image', 'table'] },
  { id: 'page', tools: ['find', 'export', 'aiDaily', 'aiDailyDate', 'more'] },
  // Only shown inside a table. Last, so the other buttons never move.
  { id: 'cell', tools: ['shading', 'shadingColor'] },
]
