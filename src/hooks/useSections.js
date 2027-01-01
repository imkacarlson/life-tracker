import { useState, useEffect, useCallback, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { askForText, askToConfirm } from '../stores/dialogStore'
import { showError } from '../stores/noticeStore'
import { COLOR_PALETTE } from '../utils/constants'
import {
  deleteImagesFromStorage,
  collectImagePathsForCleanup,
} from '../utils/imageCleanup'
import { clearNavHierarchyCache } from '../utils/resolveNavHierarchy'
import { runSupabaseQueryWithRetry } from '../utils/supabaseRetry'
import { saveOrder } from '../utils/saveOrder'
import { nextSortOrder, renumberItems } from '../utils/sidebarReorder'
import { useNavigationSelectionStore } from '../stores/navigationSelectionStore'
import { copySectionRows, pickUniqueTitle } from './sections/copySection'

export const useSections = (userId, getPostDeleteTarget = null) => {
  const [sections, setSections] = useState([])
  const activeNotebookId = useNavigationSelectionStore((state) => state.activeNotebookId)
  const activeSectionId = useNavigationSelectionStore((state) => state.activeSectionId)
  const selectSection = useNavigationSelectionStore((state) => state.selectSection)
  const [sectionsLoading, setSectionsLoading] = useState(false)
  const [successfullyLoadedUserId, setSuccessfullyLoadedUserId] = useState(null)
  const [loadedUserId, setLoadedUserId] = useState(null)
  const loadRequestIdRef = useRef(0)

  const loadSections = useCallback(async () => {
    if (!userId) return
    const requestId = ++loadRequestIdRef.current
    setSectionsLoading(true)
    setSuccessfullyLoadedUserId(null)
    const { data, error } = await runSupabaseQueryWithRetry(() =>
      supabase
        .from('sections')
        .select('id, title, color, sort_order, notebook_id, created_at, updated_at')
        .order('sort_order', { ascending: true, nullsFirst: true })
        .order('created_at', { ascending: true }),
    )

    if (loadRequestIdRef.current !== requestId) return

    if (error) {
      // App shows LoadErrorScreen for this.
      setLoadedUserId(userId)
      setSectionsLoading(false)
      return
    }

    setSections(data ?? [])
    setLoadedUserId(userId)
    setSuccessfullyLoadedUserId(userId)
    setSectionsLoading(false)
  }, [userId])

  // Load all sections once on login; clear on logout
  useEffect(() => {
    if (!userId) {
      loadRequestIdRef.current += 1
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset section state when the userId prop clears (logout)
      setSections([])
      setSectionsLoading(false)
      setSuccessfullyLoadedUserId(null)
      setLoadedUserId(null)
      return
    }
    void loadSections()
  }, [userId, loadSections])

  // Once sections are loaded, fill in a missing/invalid descendant for the
  // selected notebook. Complete deep-link selections survive loading unchanged.
  useEffect(() => {
    if (!userId || loadedUserId !== userId || sectionsLoading || !activeNotebookId) return
    const notebookSections = sections.filter((s) => s.notebook_id === activeNotebookId)
    if (activeSectionId && notebookSections.some((s) => s.id === activeSectionId)) return
    selectSection(activeNotebookId, notebookSections[0]?.id ?? null)
  }, [
    activeNotebookId,
    activeSectionId,
    loadedUserId,
    sections,
    sectionsLoading,
    selectSection,
    userId,
  ])

  const lastPositionIn = (notebookId) =>
    nextSortOrder(sections.filter((section) => section.notebook_id === notebookId))

  // Returns the new section so the caller can open it.
  const createSection = async (session, notebookId) => {
    if (!session || !notebookId) return null
    const title = await askForText({ title: 'New section', placeholder: 'Name', confirmLabel: 'Create' })
    if (!title) return null
    const color = COLOR_PALETTE[sections.length % COLOR_PALETTE.length]
    const { data, error } = await supabase
      .from('sections')
      .insert({
        title: title.trim(),
        user_id: session.user.id,
        notebook_id: notebookId,
        color,
        sort_order: lastPositionIn(notebookId),
      })
      .select()
      .single()

    if (error) {
      showError('Couldn\u2019t create the section', error)
      return null
    }

    setSections((prev) => [...prev, data])
    return data
  }

  const renameSection = async (section) => {
    if (!section) return
    const nextTitle = await askForText({ title: 'Rename section', value: section.title })
    if (!nextTitle) return
    const { error } = await supabase
      .from('sections')
      .update({ title: nextTitle.trim(), updated_at: new Date().toISOString() })
      .eq('id', section.id)

    if (error) {
      showError('Couldn\u2019t rename the section', error)
      return
    }

    setSections((prev) =>
      prev.map((item) => (item.id === section.id ? { ...item, title: nextTitle.trim() } : item)),
    )
  }

  const deleteSection = async (section) => {
    if (!section) return
    const confirmDelete = await askToConfirm({
      title: `Delete \u201c${section.title}\u201d?`,
      message: 'All of its pages will be deleted too. This can\u2019t be undone.',
      confirmLabel: 'Delete section',
      danger: true,
    })
    if (!confirmDelete) return

    // Collect image paths from all pages in this section before cascade delete.
    const { imagePaths, error: pagesError } = await collectImagePathsForCleanup(() =>
      runSupabaseQueryWithRetry(() =>
        supabase
          .from('pages')
          .select('id, content')
          .eq('section_id', section.id)
          .order('id'),
      ),
    )

    if (pagesError) {
      showError('Couldn\u2019t delete the section', pagesError)
      return
    }

    const { error } = await supabase.from('sections').delete().eq('id', section.id)

    if (error) {
      showError('Couldn\u2019t delete the section', error)
      return
    }

    // Clean up images after successful DB delete (fire-and-forget).
    if (imagePaths.length > 0) {
      deleteImagesFromStorage(imagePaths)
    }

    clearNavHierarchyCache()
    const selection = useNavigationSelectionStore.getState()
    const notebookSectionsBefore = sections.filter((s) => s.notebook_id === selection.activeNotebookId)
    const deletedIndex = notebookSectionsBefore.findIndex((s) => s.id === section.id)
    const nextSections = sections.filter((item) => item.id !== section.id)
    setSections(nextSections)
    const notebookSections = nextSections.filter((s) => s.notebook_id === selection.activeNotebookId)
    // Land on the most-recent previous section (else the adjacent sibling).
    if (selection.activeSectionId === section.id) {
      selectSection(
        selection.activeNotebookId,
        getPostDeleteTarget?.(notebookSections, section.id, deletedIndex) ??
          notebookSections[0]?.id ??
          null,
      )
    }
  }

  const moveSection = async (section, destNotebookId) => {
    if (!section || !destNotebookId) return false
    const sortOrder = lastPositionIn(destNotebookId)
    const { error } = await supabase
      .from('sections')
      .update({
        notebook_id: destNotebookId,
        sort_order: sortOrder,
        updated_at: new Date().toISOString(),
      })
      .eq('id', section.id)

    if (error) {
      showError('Couldn\u2019t move the section', error)
      return false
    }

    clearNavHierarchyCache()
    // Moved to the end of the list too, since that is the order the sidebar shows.
    setSections((prev) => [
      ...prev.filter((item) => item.id !== section.id),
      { ...section, notebook_id: destNotebookId, sort_order: sortOrder },
    ])
    return true
  }

  // Returns the copy, or null if it didn't work.
  const copySection = async (section, destNotebookId, session) => {
    if (!section || !destNotebookId || !session) return null
    const destSections = sections.filter((item) => item.notebook_id === destNotebookId)
    try {
      const copy = await copySectionRows({
        section,
        title: pickUniqueTitle(section.title, destSections.map((item) => item.title)),
        destNotebookId,
        sortOrder: nextSortOrder(destSections),
        userId: session.user.id,
      })
      setSections((prev) => [...prev, copy])
      return copy
    } catch (error) {
      showError('Couldn\u2019t copy the section', error)
      return null
    }
  }

  // Show one notebook's sections in their new order straight away, then save the
  // positions that changed. Every notebook's sections share one list, and only
  // the order within a notebook matters.
  const reorderSections = useCallback((notebookId, nextSections) => {
    const { reordered, changed } = renumberItems(nextSections)
    setSections((prev) => [
      ...prev.filter((section) => section.notebook_id !== notebookId),
      ...reordered,
    ])
    return saveOrder('sections', changed)
  }, [])

  const activeSection = sections.find((section) => section.id === activeSectionId) ?? null

  return {
    sections,
    sectionsLoading,
    sectionsLoaded: Boolean(userId) && successfullyLoadedUserId === userId,
    sectionsLoadFailed:
      Boolean(userId) &&
      !sectionsLoading &&
      loadedUserId === userId &&
      successfullyLoadedUserId !== userId,
    activeSectionId,
    activeSection,
    createSection,
    renameSection,
    deleteSection,
    moveSection,
    copySection,
    reorderSections,
  }
}
