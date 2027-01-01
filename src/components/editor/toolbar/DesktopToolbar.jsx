import { DESKTOP_GROUPS, TOOL_DEFINITIONS } from './toolRegistry'
import { useToolbarContext } from './ToolbarContext'

const AI_DAILY_TOOLS = ['aiDaily', 'aiDailyDate']

/** The laptop toolbar: every tool in one row, grouped. */
function DesktopToolbar({ editor }) {
  const { showAiDaily } = useToolbarContext()

  return DESKTOP_GROUPS.map((group) => (
    <div key={group.id} className="toolbar-group">
      {group.tools
        .filter((id) => showAiDaily || !AI_DAILY_TOOLS.includes(id))
        .map((id) => {
          const { Component } = TOOL_DEFINITIONS[id]
          return <Component key={id} editor={editor} />
        })}
    </div>
  ))
}

export default DesktopToolbar
