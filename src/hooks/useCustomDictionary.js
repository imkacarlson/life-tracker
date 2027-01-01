import { useCallback, useEffect, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { isTouchOnlyDevice } from '../utils/device'
import { addWord as addWordToChecker } from '../lib/spellChecker'
import { showError } from '../stores/noticeStore'

// Custom spell-check dictionary, synced across devices via Supabase.
//
// Desktop-only: on touch-only devices the hook does nothing (no fetch, no
// nspell import side effects) so phones stay lightweight. On desktop it loads
// the user's saved words on mount and seeds them into the shared nspell checker
// (buffered until the dictionary finishes loading), and exposes addWord() for
// the right-click "Add to dictionary" action.
export const useCustomDictionary = (userId) => {
  // Lowercased set for case-insensitive dedupe.
  const loadedRef = useRef(new Set())
  const isDesktop = !isTouchOnlyDevice()

  useEffect(() => {
    if (!isDesktop || !userId) return
    let cancelled = false

    ;(async () => {
      const { data, error } = await supabase
        .from('custom_dictionary')
        .select('word')
        .eq('user_id', userId)

      if (error) {
        console.error('Failed to load custom dictionary:', error)
        return
      }
      if (cancelled) return

      const seen = new Set()
      for (const row of data ?? []) {
        const word = row?.word
        if (!word) continue
        const lower = word.toLowerCase()
        if (seen.has(lower)) continue
        seen.add(lower)
        addWordToChecker(word)
      }
      loadedRef.current = seen
    })()

    return () => {
      cancelled = true
    }
  }, [isDesktop, userId])

  const addWord = useCallback(
    async (rawWord) => {
      const word = typeof rawWord === 'string' ? rawWord.trim() : ''
      if (!isDesktop || !userId || !word) return

      const lower = word.toLowerCase()
      // Already known — still make sure nspell has it, then bail (no duplicate row).
      if (loadedRef.current.has(lower)) {
        addWordToChecker(word)
        return
      }

      // Stop underlining it right away, before the save finishes.
      loadedRef.current.add(lower)
      addWordToChecker(word)

      const { error } = await supabase
        .from('custom_dictionary')
        .insert({ user_id: userId, word })

      if (error) {
        loadedRef.current.delete(lower)
        showError(`Couldn’t save “${word}” to your dictionary`, error)
      }
    },
    [isDesktop, userId],
  )

  return { addWord }
}
