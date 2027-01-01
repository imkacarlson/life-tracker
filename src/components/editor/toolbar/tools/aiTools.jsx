import { AiIcon, ChevronDownIcon } from '../../ToolbarIcons'
import { useEditorUIStore } from '../../../../stores/editorUIStore'
import AiDailyPicker from '../AiDailyPicker'
import { useToolbarContext } from '../ToolbarContext'
import { PopoverBtn } from './PopoverBtn'
import { Btn } from './ToolButton'

/** Writes today's AI Daily at the cursor. */
export function AiDailyTool() {
  const { onAiDailyGenerate } = useToolbarContext()
  const aiLoading = useEditorUIStore((s) => s.aiLoading)

  return (
    <Btn
      disabled={aiLoading}
      className="toolbar-btn-ai"
      onActivate={() => onAiDailyGenerate(new Date())}
      title={aiLoading ? 'Writing AI Daily\u2026' : 'AI Daily for today'}
    >
      <AiIcon />
      <span className="toolbar-btn-label">{aiLoading ? '\u2026' : 'AI'}</span>
    </Btn>
  )
}

/** The same for a day you pick. On a phone this is the only AI Daily button. */
export function AiDailyDateTool() {
  const { isPhoneLayout, onAiDailyGenerate } = useToolbarContext()
  const aiLoading = useEditorUIStore((s) => s.aiLoading)

  return (
    <PopoverBtn
      disabled={aiLoading}
      title={isPhoneLayout ? 'AI Daily' : 'AI Daily for another day'}
      className={isPhoneLayout ? 'toolbar-btn-ai' : 'toolbar-btn-caret'}
      buttonContent={isPhoneLayout ? <AiIcon /> : <ChevronDownIcon />}
      popoverLabel="AI Daily"
    >
      {(close) => (
        <AiDailyPicker
          onGenerate={(date) => {
            close()
            onAiDailyGenerate(date)
          }}
        />
      )}
    </PopoverBtn>
  )
}
