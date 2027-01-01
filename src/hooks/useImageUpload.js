import { useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { hideNotice, showError, showNotice, showProgress } from '../stores/noticeStore'

const MAX_IMAGE_SIZE = 10 * 1024 * 1024 // 10 MB
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif']

const uploadImage = async (file, userId) => {
  const extension = file.name.split('.').pop()
  const path = `${userId}/${crypto.randomUUID()}.${extension}`
  const images = supabase.storage.from('tracker-images')

  const { data: uploaded, error: uploadError } = await images.upload(path, file, {
    cacheControl: '3600',
    upsert: false,
  })
  if (uploadError) throw uploadError

  const { data: signed, error: signError } = await images.createSignedUrl(uploaded.path, 60 * 60)
  if (signError) throw signError
  return { src: signed.signedUrl, storagePath: uploaded.path }
}

/** Gives back a function that uploads an image and puts it at the cursor. */
export const useImageUpload = (userId, editor) =>
  useCallback(
    async (file) => {
      if (!userId || !editor) return
      if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
        showNotice('That kind of image isn\u2019t supported. Use a JPEG, PNG, GIF, WebP or AVIF.')
        return
      }
      if (file.size > MAX_IMAGE_SIZE) {
        showNotice('That image is too big. The limit is 10 MB.')
        return
      }

      const progressNotice = showProgress('Adding the image\u2026')
      let image
      try {
        image = await uploadImage(file, userId)
      } catch (error) {
        showError('Couldn\u2019t add the image', error)
        return
      }
      hideNotice(progressNotice)

      if (editor.isDestroyed) {
        showNotice('You left the page before the image finished uploading, so it wasn\u2019t added.')
        return
      }
      editor.chain().focus().setImage({ ...image, alt: file.name }).run()
    },
    [userId, editor],
  )
