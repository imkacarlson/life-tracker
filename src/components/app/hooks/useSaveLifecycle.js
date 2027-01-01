import { useCallback, useEffect } from 'react'
import { askToConfirm } from '../../../stores/dialogStore'
import { isIntentionalReload, setBeforeReloadHandler } from '../../../utils/reloadCoordinator'

export function useSaveLifecycle({ isSaving, saveEverythingNow }) {
  // Gives back true when it is fine to leave.
  const confirmLeaveWhileSaving = useCallback(async () => {
    if (!isSaving) return true
    return askToConfirm({
      title: 'Still saving',
      message: 'Your latest changes haven\u2019t finished saving. Sign out anyway?',
      confirmLabel: 'Sign out',
      danger: true,
    })
  }, [isSaving])

  useEffect(() => {
    const handleBeforeUnload = (event) => {
      saveEverythingNow()
      if (isIntentionalReload()) return
      if (!isSaving) return
      event.preventDefault()
      event.returnValue = ''
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        saveEverythingNow()
      }
    }
    const handlePageHide = () => {
      saveEverythingNow()
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('pagehide', handlePageHide)
    const unsubscribeBeforeReload = setBeforeReloadHandler(saveEverythingNow)
    return () => {
      unsubscribeBeforeReload()
      window.removeEventListener('beforeunload', handleBeforeUnload)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('pagehide', handlePageHide)
    }
  }, [isSaving, saveEverythingNow])

  return { confirmLeaveWhileSaving }
}
