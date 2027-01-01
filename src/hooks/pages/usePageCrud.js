import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { EMPTY_DOC } from '../../utils/constants'
import { collectAllImagePaths, deleteImagesFromStorage } from '../../utils/imageCleanup'
import { clearPageDraft } from '../../utils/localDrafts'
import { clearNavHierarchyCache } from '../../utils/resolveNavHierarchy'
import { insertPageAfter, reindexSortOrder } from '../../utils/sidebarReorder'
import { toClientPage } from '../../utils/pageModel'
import { runSupabaseQueryWithRetry } from '../../utils/supabaseRetry'
import { deletePageBatch } from './deletePageBatch'
import { useNavigationSelectionStore } from '../../stores/navigationSelectionStore'

const getNextSortOrder = (pages) => {
  const orders = pages
    .map((page) => page.sort_order)
    .filter((value) => typeof value === 'number')
  return orders.length > 0 ? Math.max(...orders) + 1 : 1
}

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
  pages,
  pagesRef,
  activePageRef,
  pageContentCacheRef,
  setPages,
  setMessage,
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
  const activeNotebookId = useNavigationSelectionStore((state) => state.activeNotebookId)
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

  // Reordering can target any expanded section, not only the active one.
  const reorderSectionPages = useCallback(
    async (sectionId, nextPages) => {
      if (!userId || !sectionId || !Array.isArray(nextPages)) return
      const reordered = reindexSortOrder(nextPages)
      seedSectionPages(sectionId, reordered)
      if (sectionId === activeSectionId) {
        setPages(reordered)
      }

      const updates = reordered.map((item) =>
        supabase.from('pages').update({ sort_order: item.sort_order }).eq('id', item.id),
      )
      const results = await Promise.all(updates)
      const error = results.find((result) => result.error)?.error
      if (error) {
        setMessage(error.message)
        return
      }

      seedSectionPages(sectionId, reordered)
      if (sectionId === activeSectionId) {
        setPages(reordered)
      }
    },
    [activeSectionId, seedSectionPages, setMessage, setPages, userId],
  )

  const createPage = async (session, sectionId) => {
    if (!session || !sectionId) return
    setMessage('')
    const title = 'Untitled'
    const provisionalSortOrder = getNextSortOrder(pages)
    const { data, error } = await insertPage({
      session, sectionId, title, content: EMPTY_DOC, sortOrder: provisionalSortOrder,
    })

    if (error) {
      setMessage(error.message)
      return
    }

    const created = { ...toClientPage(data), sort_order: provisionalSortOrder }
    // New pages appear immediately after the selected page, then use the same
    // persisted reorder path as drag-and-drop.
    const desiredOrder = insertPageAfter(pages, created, activePageId)
    await reorderSectionPages(sectionId, desiredOrder)
    setPageContent(data.id, EMPTY_DOC, data.updated_at, data.title)
    selectPage(activeNotebookId, sectionId, data.id)
  }

  const setDailySourcePage = useCallback(
    async (pageId) => {
      if (!userId || !activeSectionId || !pageId) return
      const currentPages = pagesRef.current
      const target = currentPages.find((item) => item.id === pageId)
      if (!target || target.isDailySource) return

      setMessage('')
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
        setMessage(clearError.message)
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
        setMessage(setError.message)
        await loadPages(activeSectionId)
        setDailySourceSaving(false)
        return
      }

      setDailySourceSaving(false)
    },
    [
      activeSectionId,
      loadPages,
      markCachedDailySourcePage,
      seedSectionPages,
      setMessage,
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

  const deletePage = async (pageToDelete = null) => {
    const page =
      pageToDelete != null &&
      typeof pageToDelete === 'object' &&
      typeof pageToDelete.id === 'string' &&
      typeof pageToDelete.title === 'string' &&
      !('nativeEvent' in pageToDelete)
        ? pageToDelete
        : activePageRef.current
    if (!page) return
    const confirmDelete = window.confirm(`Delete "${page.title}"? This cannot be undone.`)
    if (!confirmDelete) return

    const pageContent = pageContentCacheRef.current[page.id]?.content ?? null
    const imagePaths = collectAllImagePaths([{ ...page, content: pageContent }])
    const { error } = await supabase.from('pages').delete().eq('id', page.id)

    if (error) {
      setMessage(error.message)
      return
    }

    if (imagePaths.length > 0) {
      void deleteImagesFromStorage(imagePaths)
    }

    forgetDeletedPages([page])
  }

  // Delete several pages (sidebar Shift+click selection) after one confirmation.
  const deletePages = async (pagesToDelete) => {
    if (!pagesToDelete?.length) return
    const total = pagesToDelete.length
    const label = total === 1 ? `"${pagesToDelete[0].title}"` : `${total} pages`
    if (!window.confirm(`Delete ${label}? This cannot be undone.`)) return

    setMessage('')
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
      setMessage(`Deleted ${deleted.size} of ${total} pages. ${failedCount} could not be deleted: ${errorMessage}`)
    }
  }

  return {
    dailySourceSaving,
    createPage,
    reorderSectionPages,
    setDailySourcePage,
    deletePage,
    deletePages,
  }
}
