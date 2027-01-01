import { useState, useEffect, useCallback, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { askForText, askToConfirm } from '../stores/dialogStore'
import { showError } from '../stores/noticeStore'
import {
  deleteImagesFromStorage,
  collectImagePathsForCleanup,
} from '../utils/imageCleanup'
import { clearNavHierarchyCache } from '../utils/resolveNavHierarchy'
import { runSupabaseQueryWithRetry } from '../utils/supabaseRetry'
import { saveOrder } from '../utils/saveOrder'
import { nextSortOrder, renumberItems } from '../utils/sidebarReorder'
import { useNavigationSelectionStore } from '../stores/navigationSelectionStore'

export const useNotebooks = (userId, getPostDeleteTarget = null) => {
  const [notebooks, setNotebooks] = useState([])
  const activeNotebookId = useNavigationSelectionStore((state) => state.activeNotebookId)
  const selectNotebook = useNavigationSelectionStore((state) => state.selectNotebook)
  const clearSelection = useNavigationSelectionStore((state) => state.clearSelection)
  // True until the initial fetch has resolved at least once. The boot splash
  // stays up while this is true so a returning user goes splash -> editor
  // without flashing the empty-account WelcomeScreen in between.
  const [notebooksLoading, setNotebooksLoading] = useState(true)
  const [loadedUserId, setLoadedUserId] = useState(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const loadRequestIdRef = useRef(0)

  const loadNotebooks = useCallback(async () => {
    if (!userId) return
    const requestId = ++loadRequestIdRef.current
    const { data, error } = await runSupabaseQueryWithRetry(() =>
      supabase
        .from('notebooks')
        .select('id, title, sort_order, created_at, updated_at')
        .order('sort_order', { ascending: true, nullsFirst: true })
        .order('created_at', { ascending: true }),
    )

    if (loadRequestIdRef.current !== requestId) return

    setLoadFailed(Boolean(error))
    if (error) {
      // App shows LoadErrorScreen for this.
      setLoadedUserId(userId)
      setNotebooksLoading(false)
      return
    }

    setNotebooks(data ?? [])
    setLoadedUserId(userId)
    setNotebooksLoading(false)
    const currentNotebookId = useNavigationSelectionStore.getState().activeNotebookId
    if (!currentNotebookId || !data?.some((item) => item.id === currentNotebookId)) {
      selectNotebook(data?.[0]?.id ?? null)
    }
  }, [selectNotebook, userId])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!userId) {
        loadRequestIdRef.current += 1
        setNotebooks([])
        clearSelection()
        setLoadedUserId(null)
        setNotebooksLoading(false)
        return
      }
      setNotebooksLoading(true)
      void loadNotebooks()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [userId, loadNotebooks, clearSelection])

  const createNotebook = useCallback(async (session) => {
    if (!session) return null
    const title = await askForText({ title: 'New notebook', placeholder: 'Name', confirmLabel: 'Create' })
    if (!title) return null
    const { data, error } = await supabase
      .from('notebooks')
      .insert({
        title: title.trim(),
        user_id: session.user.id,
        sort_order: nextSortOrder(notebooks),
      })
      .select()
      .single()

    if (error) {
      showError('Couldn\u2019t create the notebook', error)
      return null
    }

    setNotebooks((prev) => [...prev, data])
    return data
  }, [notebooks])

  const renameNotebook = async (notebook) => {
    if (!notebook) return
    const nextTitle = await askForText({ title: 'Rename notebook', value: notebook.title })
    if (!nextTitle) return
    const { error } = await supabase
      .from('notebooks')
      .update({ title: nextTitle.trim(), updated_at: new Date().toISOString() })
      .eq('id', notebook.id)

    if (error) {
      showError('Couldn\u2019t rename the notebook', error)
      return
    }

    setNotebooks((prev) =>
      prev.map((item) => (item.id === notebook.id ? { ...item, title: nextTitle.trim() } : item)),
    )
  }

  const deleteNotebook = async (notebook) => {
    if (!notebook) return
    const confirmDelete = await askToConfirm({
      title: `Delete \u201c${notebook.title}\u201d?`,
      message: 'All of its sections and pages will be deleted too. This can\u2019t be undone.',
      confirmLabel: 'Delete notebook',
      danger: true,
    })
    if (!confirmDelete) return

    // Collect image paths from all pages in this notebook before cascade delete.
    // Join through sections to find all pages belonging to this notebook.
    const { imagePaths, error: pagesError } = await collectImagePathsForCleanup(async () => {
      const { data: sectionRows, error: sectionsError } = await runSupabaseQueryWithRetry(() =>
        supabase
          .from('sections')
          .select('id')
          .eq('notebook_id', notebook.id),
      )

      if (sectionsError) {
        return { data: null, error: sectionsError }
      }

      const sectionIds = (sectionRows ?? []).map((sectionRow) => sectionRow.id)
      if (sectionIds.length === 0) {
        return { data: [], error: null }
      }

      return runSupabaseQueryWithRetry(() =>
        supabase
          .from('pages')
          .select('id, content')
          .in('section_id', sectionIds)
          .order('id'),
      )
    })

    if (pagesError) {
      showError('Couldn\u2019t delete the notebook', pagesError)
      return
    }

    const { error } = await supabase.from('notebooks').delete().eq('id', notebook.id)

    if (error) {
      showError('Couldn\u2019t delete the notebook', error)
      return
    }

    // Clean up images after successful DB delete (fire-and-forget).
    if (imagePaths.length > 0) {
      deleteImagesFromStorage(imagePaths)
    }

    clearNavHierarchyCache()
    const deletedIndex = notebooks.findIndex((item) => item.id === notebook.id)
    const nextNotebooks = notebooks.filter((item) => item.id !== notebook.id)
    setNotebooks(nextNotebooks)
    if (notebook.id === useNavigationSelectionStore.getState().activeNotebookId) {
      // Land on the most-recent previous notebook (else the adjacent sibling).
      selectNotebook(
        getPostDeleteTarget?.(nextNotebooks, notebook.id, deletedIndex) ??
          nextNotebooks[0]?.id ??
          null,
      )
    }
  }

  // Show the new order straight away, then save the positions that changed.
  const reorderNotebooks = useCallback((nextNotebooks) => {
    const { reordered, changed } = renumberItems(nextNotebooks)
    setNotebooks(reordered)
    return saveOrder('notebooks', changed)
  }, [])

  const activeNotebook = notebooks.find((notebook) => notebook.id === activeNotebookId) ?? null

  return {
    notebooks,
    notebooksLoading: Boolean(userId) && (notebooksLoading || loadedUserId !== userId),
    notebooksLoadFailed: loadFailed,
    activeNotebookId,
    activeNotebook,
    createNotebook,
    renameNotebook,
    deleteNotebook,
    reorderNotebooks,
  }
}
