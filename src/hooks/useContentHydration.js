import { useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { collectStoragePaths, applySignedUrls } from '../utils/contentHelpers'
import { withTimeout } from '../utils/promiseTimeout'

// The page waits for its image links. Past this, show the text without them.
const IMAGE_LINKS_TIMEOUT_MS = 4000

export const useContentHydration = (session) => {
  const hydrateContentWithSignedUrls = useCallback(
    async (content) => {
      if (!session) return content
      const paths = new Set()
      collectStoragePaths(content, paths)
      if (paths.size === 0) return content

      const { data } = await withTimeout(
        supabase.storage.from('tracker-images').createSignedUrls(Array.from(paths), 60 * 60),
        IMAGE_LINKS_TIMEOUT_MS,
        () => ({ data: [] }),
      )

      const signedMap = {}
      for (const { path, signedUrl } of data ?? []) {
        if (signedUrl) signedMap[path] = signedUrl
      }

      return applySignedUrls(content, signedMap)
    },
    [session],
  )

  return hydrateContentWithSignedUrls
}
