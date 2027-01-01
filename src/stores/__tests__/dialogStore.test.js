import { beforeEach, describe, expect, it } from 'vitest'
import { answerDialog, askForText, askToConfirm, showAlert, useDialogStore } from '../dialogStore'

const openDialog = () => useDialogStore.getState().dialog

describe('dialogStore', () => {
  beforeEach(() => answerDialog(null))

  it('gives the typed text back and closes', async () => {
    const answer = askForText({ title: 'Notebook name', confirmLabel: 'Create' })
    expect(openDialog()).toMatchObject({ type: 'text', title: 'Notebook name' })

    answerDialog('Garden')
    expect(await answer).toBe('Garden')
    expect(openDialog()).toBeNull()
  })

  it('gives null back when a text question is cancelled', async () => {
    const answer = askForText({ title: 'Notebook name' })
    answerDialog(null)
    expect(await answer).toBeNull()
  })

  it('answers a yes/no question with true or false', async () => {
    const yes = askToConfirm({ title: 'Delete page?' })
    answerDialog(true)
    expect(await yes).toBe(true)

    const cancelled = askToConfirm({ title: 'Delete page?' })
    answerDialog(null)
    expect(await cancelled).toBe(false)
  })

  it('cancels the open question when another one opens', async () => {
    const first = askToConfirm({ title: 'First' })
    void showAlert({ title: 'Second' })
    expect(await first).toBe(false)
    expect(openDialog().title).toBe('Second')
  })
})
