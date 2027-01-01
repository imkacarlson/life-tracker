import { useState, useEffect, useCallback, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { persistSettings } from '../lib/settingsPersistence'
import { showError } from '../stores/noticeStore'
import { EMPTY_DOC } from '../utils/constants'
import { normalizeContent, sanitizeContentForSave } from '../utils/contentHelpers'
import { SAVE_STATUS } from '../utils/saveStatus'
import { runSupabaseQueryWithRetry } from '../utils/supabaseRetry'

// Wait for a pause in typing before saving the Daily Template.
const TEMPLATE_SAVE_DELAY_MS = 2000
const TEMPLATE_RETRY_DELAY_MS = 5000

const fetchSettingsRow = (userId) =>
  runSupabaseQueryWithRetry(() =>
    supabase
      .from('settings')
      .select('id, user_id, daily_template_content, sports_scores_enabled, created_at, updated_at')
      .eq('user_id', userId)
      .maybeSingle(),
  )

const createSettingsRow = (userId) =>
  supabase
    .from('settings')
    .insert({ user_id: userId, daily_template_content: EMPTY_DOC })
    .select()
    .single()

export const useSettings = (userId, hydrateContentWithSignedUrls) => {
  const [settingsMode, setSettingsMode] = useState(null)
  // Missing until it has loaded. Settings can't be changed before then, so a
  // failed load can never overwrite what you have saved.
  const [settingsRow, setSettingsRow] = useState(null)
  const [settingsLoading, setSettingsLoading] = useState(false)
  const [templateSaveStatus, setTemplateSaveStatus] = useState(SAVE_STATUS.SAVED)
  const [settingsContentVersion, setSettingsContentVersion] = useState(0)

  const settingsRowRef = useRef(null)
  // Monotonic token so rapid toggle clicks resolve last-write-wins instead of
  // an earlier failed write rolling back a later successful one.
  const sportsToggleTokenRef = useRef(0)
  const templateContentRef = useRef(EMPTY_DOC)
  // The newest template text that hasn't been sent yet, if any.
  const unsavedTemplateRef = useRef(null)
  const templateTimerRef = useRef(null)
  const templateSaveIdRef = useRef(0)
  const saveTemplateRef = useRef(null)

  useEffect(() => {
    settingsRowRef.current = settingsRow
  }, [settingsRow])

  const scheduleTemplateSave = useCallback((delay) => {
    clearTimeout(templateTimerRef.current)
    templateTimerRef.current = setTimeout(() => void saveTemplateRef.current?.(), delay)
  }, [])

  // Save the template now. Does nothing when everything is saved already.
  const saveTemplateNow = useCallback(async () => {
    const content = unsavedTemplateRef.current
    const settingsId = settingsRowRef.current?.id
    if (!content || !settingsId) return
    clearTimeout(templateTimerRef.current)
    unsavedTemplateRef.current = null

    const saveId = ++templateSaveIdRef.current
    const { error } = await persistSettings(settingsId, {
      daily_template_content: sanitizeContentForSave(content),
    })

    // You kept typing meanwhile, so a newer save takes care of it.
    if (unsavedTemplateRef.current || saveId !== templateSaveIdRef.current) return
    if (error) {
      console.error('Saving the Daily Template failed, will try again:', error)
      unsavedTemplateRef.current = content
      setTemplateSaveStatus(SAVE_STATUS.RETRYING)
      scheduleTemplateSave(TEMPLATE_RETRY_DELAY_MS)
      return
    }
    setTemplateSaveStatus(SAVE_STATUS.SAVED)
  }, [scheduleTemplateSave])

  useEffect(() => {
    saveTemplateRef.current = saveTemplateNow
  }, [saveTemplateNow])

  useEffect(() => () => clearTimeout(templateTimerRef.current), [])

  const loadSettings = useCallback(async () => {
    if (!userId) return
    setSettingsLoading(true)
    let result = await fetchSettingsRow(userId)
    if (!result.data && !result.error) result = await createSettingsRow(userId)
    const { data: row, error } = result

    if (error) {
      // The Settings screen shows this, with a button to try again.
      console.error('Loading settings failed:', error)
      setSettingsLoading(false)
      return
    }

    templateContentRef.current = await hydrateContentWithSignedUrls(
      normalizeContent(row.daily_template_content),
    )
    setSettingsRow(row)
    setSettingsContentVersion((version) => version + 1)
    setSettingsLoading(false)
  }, [userId, hydrateContentWithSignedUrls])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!userId) {
        clearTimeout(templateTimerRef.current)
        unsavedTemplateRef.current = null
        setSettingsMode(null)
        setSettingsRow(null)
        setSettingsLoading(false)
        setTemplateSaveStatus(SAVE_STATUS.SAVED)
        setSettingsContentVersion(0)
        templateContentRef.current = EMPTY_DOC
        return
      }
      void loadSettings()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [userId, loadSettings])

  const handleTemplateChange = useCallback(
    (nextContent) => {
      if (!settingsRowRef.current) return
      templateContentRef.current = nextContent
      unsavedTemplateRef.current = nextContent
      setTemplateSaveStatus(SAVE_STATUS.SAVING)
      scheduleTemplateSave(TEMPLATE_SAVE_DELAY_MS)
    },
    [scheduleTemplateSave],
  )

  // A switch saves straight away. Show the new position first, and put it back
  // if saving fails.
  const setSportsScoresEnabled = useCallback(async (nextEnabled) => {
    const settingsId = settingsRowRef.current?.id
    if (!settingsId) return

    const token = sportsToggleTokenRef.current + 1
    sportsToggleTokenRef.current = token
    const showSwitch = (enabled) =>
      setSettingsRow((prev) => (prev ? { ...prev, sports_scores_enabled: enabled } : prev))

    showSwitch(nextEnabled)
    const { error } = await persistSettings(settingsId, { sports_scores_enabled: nextEnabled })

    // A newer click already superseded this one — let that one own the state.
    if (!error || token !== sportsToggleTokenRef.current) return
    showError('Couldn\u2019t change that setting', error)
    showSwitch(!nextEnabled)
  }, [])

  const openSettings = () => {
    setSettingsMode('hub')
    if (!settingsRow) void loadSettings()
  }

  return {
    settingsMode,
    setSettingsMode,
    settingsRow,
    settingsLoading,
    reloadSettings: loadSettings,
    templateSaveStatus,
    settingsContentVersion,
    templateContentRef,
    handleTemplateChange,
    saveTemplateNow,
    setSportsScoresEnabled,
    openSettings,
    closeSettings: () => setSettingsMode(null),
    openDailyTemplate: () => setSettingsMode('daily-template'),
    backToSettingsHub: () => setSettingsMode('hub'),
  }
}
