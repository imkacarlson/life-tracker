import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { EMPTY_DOC } from '../../utils/constants'
import { deleteImagesFromStorage } from '../../utils/imageCleanup'
import { clearPageDraft } from '../../utils/localDrafts'
import { clearNavHierarchyCache } from '../../utils/resolveNavHierarchy'
import { saveOrder } from '../../utils/saveOrder'
import { insertPageAfter, nextSortOrder, renumberItems } from '../../utils/sidebarReorder'
import { askToConfirm } from '../../stores/dialogStore'
import { showDone, showError } from '../../stores/noticeStore'
import { toClientPage } from '../../utils/pageModel'
import { getSectionPages } from '../../utils/sectionPages'
import { runSupabaseQueryWithRetry } from '../../utils/supabaseRetry'
import { deletePageBatch } from './deletePageBatch'
import { useNavigationSelectionStore } from '../../stores/navigationSelectionStore'

const insertPage = ({ session, sectionId, title, content, sortOrder }) =>
  supabase
    .from('pages')
    .insert({
      title,
      user_id: session.user.id,
      content,
      section_id: sectionId,
      sort_order: sortOrder,
    })
    .select()
    .single()

const pageBatchDb = {
  fetchContents: (ids) =>
    runSupabaseQueryWithRetry(() => supabase.from('pages').select('id, content').in('id', ids)),
  deleteRows: (ids) =>
    runSupabaseQueryWithRetry(() => supabase.from('pages').delete().in('id', ids)),
  fetchExisting: (ids) =>
    runSupabaseQueryWithRetry(() => supabase.from('pages').select('id').in('id', ids)),
}

export function usePageCrud({
  userId,
  pagesRef,
  sectionPageCacheRef,
  activePageRef,
  setPages,
  setPageContent,
  seedSectionPages,
  removeCachedPage,
  markCachedDailySourcePage,
  loadPages,
  getPostDeleteTarget,
  clearPendingTitle,
  flushSaveForPage,
  discardPendingSave,
}) {
  const activeSectionId = useNavigationSelectionStore((state) => state.activeSectionId)
  const activePageId = useNavigationSelectionStore((state) => state.activePageId)
  const selectPage = useNavigationSelectionStore((state) => state.selectPage)
  const selectSection = useNavigationSelectionStore((state) => state.selectSection)
  const [dailySourceSaving, setDailySourceSaving] = useState(false)

  useEffect(() => {
    if (userId) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset mutation status on sign-out
    setDailySourceSaving(false)
  }, [userId])

  // Show the new order straight away, then save the positions that changed.
  // Works for any section in the sidebar, not only the open one.
  const reorderSectionPages = useCallback(
    (sectionId, nextPages) => {
      const { reordered, changed } = renumberItems(nextPages)
      seedSectionPages(sectionId, reordered)
      if (sectionId === activeSectionId) setPages(reordered)
      return saveOrder('pages', changed)
    },
    [activeSectionId, seedSectionPages, setPages],
  )

  // Works for any section, not just the open one. Returns the new page.
  const createPage = async (session, sectionId) => {
    if (!session || !sectionId) return null
    const title = 'Untitled'
    const sectionPages =
      sectionId === activeSectionId
        ? pagesRef.current
        : getSectionPages(sectionPageCacheRef.current, sectionId)
    const provisionalSortOrder = nextSortOrder(sectionPages)
    const { data, error } = await insertPage({
      session, sectionId, title, content: EMPTY_DOC, sortOrder: provisionalSortOrder,
    })

    if (error) {
      showError('Couldn\u2019t create the page', error)
      return null
    }

    const created = { ...toClientPage(data), sort_order: provisionalSortOrder }
    setPageContent(data.id, EMPTY_DOC, data.updated_at, data.title)
    // Put it right below the open page. The positions save in the background, so
    // you can start writing straight away.
    void reorderSectionPages(sectionId, insertPageAfter(sectionPages, created, activePageId))
    return created
  }

  const setDailySourcePage = useCallback(
    async (pageId) => {
      if (!userId || !activeSectionId || !pageId) return
      const currentPages = pagesRef.current
      const target = currentPages.find((item) => item.id === pageId)
      if (!target || target.isDailySource) return

      setDailySourceSaving(true)
      setPages((previous) =>
        previous.map((item) => ({
          ...item,
          isDailySource: item.id === pageId,
        })),
      )
      markCachedDailySourcePage(activeSectionId, pageId)

      const { error: clearError } = await supabase
        .from('pages')
        .update({ is_tracker_page: false })
        .eq('section_id', activeSectionId)
        .eq('user_id', userId)
        .eq('is_tracker_page', true)

      if (clearError) {
        setPages(currentPages)
        showError('Couldn\u2019t change the tracker page', clearError)
        seedSectionPages(activeSectionId, currentPages)
        setDailySourceSaving(false)
        return
      }

      const { error: setError } = await supabase
        .from('pages')
        .update({
          is_tracker_page: true,
          updated_at: new Date().toISOString(),
        })
        .eq('id', pageId)
        .eq('section_id', activeSectionId)
        .eq('user_id', userId)

      if (setError) {
        setPages(currentPages)
        showError('Couldn\u2019t change the tracker page', setError)
        await loadPages(activeSectionId)
        setDailySourceSaving(false)
        return
      }

      setDailySourceSaving(false)
      showDone('This is now the tracker page')
    },
    [
      activeSectionId,
      loadPages,
      markCachedDailySourcePage,
      seedSectionPages,
      setPages,
      pagesRef,
      userId,
    ],
  )

  // After pages are gone from the database: drop every local trace of them and,
  // if the open page was one of them, land on a page that still exists.
  const forgetDeletedPages = (deletedPages) => {
    if (deletedPages.length === 0) return
    const deletedIds = new Set(deletedPages.map((page) => page.id))
    const survives = (item) => !deletedIds.has(item.id)
    const pagesBefore = pagesRef.current
    const nextPages = pagesBefore.filter(survives)

    clearNavHierarchyCache()
    setPages((previous) => previous.filter(survives))
    for (const page of deletedPages) {
      removeCachedPage(page.section_id ?? activeSectionId, page.id)
      clearPendingTitle(page.id)
      discardPendingSave(page.id)
      clearPageDraft(page.id)
    }

    const selection = useNavigationSelectionStore.getState()
    const openPageId = selection.activePageId
    if (!deletedIds.has(openPageId)) return
    // Where the open page's old slot ends up once the deleted pages are removed.
    const openIndex = pagesBefore.findIndex((item) => item.id === openPageId)
    const slot = pagesBefore.slice(0, Math.max(openIndex, 0)).filter(survives).length
    const nextPageId =
      getPostDeleteTarget?.(nextPages, openPageId, slot) ?? nextPages[0]?.id ?? null
    if (nextPageId) {
      selectPage(selection.activeNotebookId, selection.activeSectionId, nextPageId)
    } else {
      selectSection(selection.activeNotebookId, selection.activeSectionId)
    }
  }

  const deleteActivePage = () => {
    if (activePageRef.current) return deletePages([activePageRef.current])
  }

  // Delete one or more pages after a single confirmation.
  const deletePages = async (pagesToDelete) => {
    if (!pagesToDelete?.length) return
    const total = pagesToDelete.length
    const label = total === 1 ? `\u201c${pagesToDelete[0].title}\u201d` : `${total} pages`
    const confirmed = await askToConfirm({
      title: `Delete ${label}?`,
      message: 'This can\u2019t be undone.',
      confirmLabel: total === 1 ? 'Delete page' : `Delete ${total} pages`,
      danger: true,
    })
    if (!confirmed) return

    const ids = pagesToDelete.map((page) => page.id)
    // Let unsaved typing finish saving first, so a late save can't hit a page
    // that no longer exists (and nothing is lost if the delete fails).
    await Promise.all(ids.map((id) => flushSaveForPage(id)))

    const { deletedIds, imagePaths, errorMessage } = await deletePageBatch(ids, pageBatchDb)
    if (imagePaths.length > 0) {
      void deleteImagesFromStorage(imagePaths)
    }

    const deleted = new Set(deletedIds)
    forgetDeletedPages(pagesToDelete.filter((page) => deleted.has(page.id)))

    const failedCount = total - deleted.size
    if (failedCount > 0) {
      showError(
        total === 1
          ? `Couldn\u2019t delete ${label}`
          : `Deleted ${deleted.size} of ${total} pages, but couldn\u2019t delete the other ${failedCount}`,
        errorMessage,
      )
    }
  }

  return {
    dailySourceSaving,
    createPage,
    reorderSectionPages,
    setDailySourcePage,
    deleteActivePage,
    deletePages,
  }
}
