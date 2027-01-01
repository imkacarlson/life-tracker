import { beforeEach, describe, expect, it } from 'vitest'
import {
  hideNotice, showDone, showError, showNotice, showProgress, useNoticeStore,
} from '../noticeStore'

const current = () => useNoticeStore.getState().notice

describe('noticeStore', () => {
  beforeEach(() => hideNotice())

  it('shows the latest message', () => {
    showNotice('First')
    showNotice('Second')
    expect(current()).toMatchObject({ message: 'Second', kind: 'notice' })
  })

  it('tells small confirmations and progress apart', () => {
    showDone('Copied')
    expect(current()).toMatchObject({ message: 'Copied', kind: 'done' })
    showProgress('Adding the image')
    expect(current()).toMatchObject({ message: 'Adding the image', kind: 'progress' })
  })

  it('words errors plainly', () => {
    showError("Couldn't save", { message: 'Failed to fetch' })
    expect(current().message).toBe("Couldn't save. Check your connection and try again.")
  })

  it('leaves a newer message alone when asked to hide an older one', () => {
    const older = showNotice('Older')
    showNotice('Newer')
    hideNotice(older)
    expect(current().message).toBe('Newer')
  })
})
