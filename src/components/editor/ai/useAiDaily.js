import { supabase } from '../../../lib/supabase'
import { showAlert } from '../../../stores/dialogStore'
import { useEditorUIStore } from '../../../stores/editorUIStore'
import { useNavigationSelectionStore } from '../../../stores/navigationSelectionStore'
import { hideNotice, showProgress } from '../../../stores/noticeStore'
import {
  hasMeaningfulTemplate,
  hydrateContentWithSignedUrls,
  normalizeTemplateContent,
} from '../templateHelpers'
import { buildDailyInsertContent } from './dailyDocBuilders'
import { useDailyInsert } from './useDailyInsert'

export function useAiDaily({
  editor,
  ready,
  notebookId,
  sectionId,
  pageId,
  allPages,
  dailySourcePage,
  loadPageContentById,
  userId,
}) {
  useDailyInsert({ editor, pageId, ready })

  const loadDailyTemplateNodes = async () => {
    if (!userId) return []
    const { data, error } = await supabase
      .from('settings')
      .select('daily_template_content')
      .eq('user_id', userId)
      .maybeSingle()
    if (error) {
      console.error('Failed to load daily template:', error)
      return []
    }
    const doc = normalizeTemplateContent(data?.daily_template_content)
    if (!hasMeaningfulTemplate(doc)) return []
    const hydrated = await hydrateContentWithSignedUrls(doc, supabase)
    const nodes = Array.isArray(hydrated.content) ? hydrated.content : []
    return JSON.parse(JSON.stringify(nodes))
  }

  const handleGenerateDaily = async (selectedDate) => {
    const { aiLoading, setAiLoading, setDailyInsert } = useEditorUIStore.getState()
    if (!editor || aiLoading) return

    const sourcePage =
      dailySourcePage ?? (allPages || []).find((page) => page.isDailySource) ?? null
    if (!sourcePage) {
      void showAlert({
        title: 'Choose a tracker page first',
        message:
          'AI Daily reads your tasks from one page in this section. Open that page, then pick More \u2192 Set this page as tracker.',
      })
      return
    }

    setAiLoading(true)
    const progressNotice = showProgress('Writing AI Daily\u2026')
    setDailyInsert({ pageId, position: editor.state.selection.to, content: null })
    try {
      const today = selectedDate.toLocaleDateString('en-CA')
      const dayOfWeek = selectedDate.toLocaleDateString('en-US', { weekday: 'long' })

      let sourceContent = null
      if (sourcePage.id === pageId) {
        sourceContent = editor.getJSON()
      } else if (loadPageContentById) {
        sourceContent = await loadPageContentById(sourcePage.id)
      }

      if (!sourceContent || typeof sourceContent !== 'object') {
        throw new Error('Tracker page content could not be loaded.')
      }

      const sourcePagesForModel = [
        {
          title: sourcePage.title,
          pageId: sourcePage.id,
          content: sourceContent,
        },
      ]

      const { data: sessionData } = await supabase.auth.getSession()
      const session = sessionData.session
      if (!session) {
        throw new Error('You must be logged in to use AI Daily')
      }

      const { data, error } = await supabase.functions.invoke('generate-daily', {
        body: {
          // Only the older generate-daily function reads these two. Remove them
          // once the current one is deployed.
          provider: 'anthropic',
          model: 'claude-sonnet-5-5',
          trackerPages: sourcePagesForModel,
          today,
          dayOfWeek,
        },
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      })
      if (error) {
        throw new Error('The server didn\u2019t answer. Check your connection and try again.', { cause: error })
      }
      const asapTasks = Array.isArray(data?.asap)
        ? data.asap
        : Array.isArray(data?.tasks)
          ? data.tasks
          : []
      const fyiTasks = Array.isArray(data?.fyi) ? data.fyi : []
      let templateNodes = []
      try {
        templateNodes = await loadDailyTemplateNodes()
      } catch (err) {
        console.error('Failed to load daily template:', err)
        templateNodes = []
      }
      if (asapTasks.length === 0 && fyiTasks.length === 0 && templateNodes.length === 0) {
        setDailyInsert(null)
        void showAlert({
          title: 'Nothing to add',
          message: `AI Daily found no tasks for that day on \u201c${sourcePage.title}\u201d.`,
        })
        return
      }

      const insertContent = buildDailyInsertContent({
        selectedDate,
        asapTasks,
        fyiTasks,
        templateNodes,
        warning: data?.warning,
        notebookId,
        sectionId,
        sourcePageId: sourcePage.id,
      })
      const target = useEditorUIStore.getState().dailyInsert
      setDailyInsert({ ...target, content: insertContent })
      if (useNavigationSelectionStore.getState().activePageId !== target.pageId) {
        void showAlert({
          title: 'AI Daily is ready',
          message: 'You opened another page while it was being written. It will be added when you go back to the page you started from.',
        })
      }
    } catch (err) {
      console.error('AI generation failed:', err)
      setDailyInsert(null)
      void showAlert({
        title: 'AI Daily didn\u2019t work',
        message: err.message || String(err),
      })
    } finally {
      hideNotice(progressNotice)
      setAiLoading(false)
    }
  }

  return { handleGenerateDaily }
}
