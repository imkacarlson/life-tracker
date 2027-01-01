import { useEditorUIStore } from '../../../stores/editorUIStore'
import { ChevronDownIcon, ChevronUpIcon } from '../ToolbarIcons'
import { PHONE_TOOLS, PHONE_TRAY_TOOLS, TOOL_DEFINITIONS } from './toolRegistry'
import { useToolbarContext } from './ToolbarContext'
import { Btn } from './tools/ToolButton'

/** The phone toolbar: one row of everyday tools, and a tray with the rest. */
function PhoneToolbar({ editor }) {
  const { showAiDaily } = useToolbarContext()
  const expanded = useEditorUIStore((s) => s.toolbarExpanded)
  const setExpanded = useEditorUIStore((s) => s.setToolbarExpanded)

  const renderTool = (id) => {
    const { Component } = TOOL_DEFINITIONS[id]
    return <Component key={id} editor={editor} />
  }
  const trayTools = PHONE_TRAY_TOOLS.filter((id) => id !== 'aiDailyDate' || showAiDaily)

  return (
    <>
      {expanded ? <div className="toolbar-tray">{trayTools.map(renderTool)}</div> : null}
      <div className="toolbar-row">
        {PHONE_TOOLS.map(renderTool)}
        <Btn
          disabled={false}
          className="toolbar-expand-toggle"
          onActivate={() => setExpanded((prev) => !prev)}
          ariaLabel={expanded ? 'Show fewer tools' : 'Show more tools'}
          testId="toolbar-expand-toggle"
        >
          {expanded ? <ChevronDownIcon /> : <ChevronUpIcon />}
        </Btn>
      </div>
    </>
  )
}

export default PhoneToolbar
