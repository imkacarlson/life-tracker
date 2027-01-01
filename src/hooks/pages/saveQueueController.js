import { mergePage } from '../../utils/pageMerge'
import { detectSaveConflict } from '../../utils/draftHelpers'
import { clearPageDraft, writePageDraft } from '../../utils/localDrafts'
import { classifySaveResult } from '../../utils/saveConflict'
import { SAVE_STATUS } from '../../utils/saveStatus'

const DRAFT_DELAY = 250
const SAVE_DELAY = 2000
const RETRY_DELAY = 5000

const defaultDraftStorage = {
  write: writePageDraft,
  clear: clearPageDraft,
}

export function createSaveQueueController({
  persistPage,
  // Optional: a synchronous variant of persistPage used only by flushAll().
  // Returns false when it declines the payload; otherwise it has dispatched the
  // save and may return a promise of 'delivered' | 'rejected' | 'failed' that
  // settles if the tab lives long enough to hear back (see useSaveQueue).
  persistPageBeacon = null,
  fetchServerPage,
  getKnownUpdatedAt,
  getBasePage = () => undefined,
  applyMergedContent,
  onMerged,
  setKnownUpdatedAt,
  onPendingChange,
  onStatusChange,
  onConflict,
  onError,
  onSaved,
  onDraftCleared,
  draftStorage = defaultDraftStorage,
}) {
  let saveTimers = {}
  let retryTimers = {}
  let inFlight = {}
  let queuedPayloads = {}
  let draftWriteTimers = {}
  let latestDraftKeys = {}
  // pageId -> promise that settles once we know what happened to a beacon save.
  let beaconAcks = {}

  const clearScheduled = (timers, pageId) => {
    if (!timers[pageId]) return
    clearTimeout(timers[pageId])
    timers[pageId] = null
  }

  const hasPendingForPage = (pageId) =>
    Boolean(
      pageId &&
        (saveTimers[pageId] ||
          retryTimers[pageId] ||
          inFlight[pageId] ||
          queuedPayloads[pageId]),
    )

  const hasPending = () =>
    [saveTimers, retryTimers, inFlight, queuedPayloads].some((entries) =>
      Object.values(entries).some(Boolean),
    )

  const notifyPending = () => onPendingChange(hasPending())

  const hasLocalChanges = (pageId) =>
    Boolean(
      pageId &&
        (queuedPayloads[pageId] || inFlight[pageId] || latestDraftKeys[pageId]),
    )

  const scheduleDraftWrite = (pageId, draft, draftKey) => {
    latestDraftKeys[pageId] = draftKey
    clearScheduled(draftWriteTimers, pageId)
    draftWriteTimers[pageId] = setTimeout(() => {
      draftStorage.write(pageId, draft)
      draftWriteTimers[pageId] = null
    }, DRAFT_DELAY)
  }

  const maybeClearDraft = (pageId, payloadKey) => {
    if (!payloadKey || hasPendingForPage(pageId)) return
    if (latestDraftKeys[pageId] !== payloadKey) return
    clearScheduled(draftWriteTimers, pageId)
    draftStorage.clear(pageId)
    delete latestDraftKeys[pageId]
    onDraftCleared(pageId)
  }

  async function prepareMerge(pageId, candidate, server) {
    // The editor checks that nobody typed during image hydration. The caller
    // also checks the queue, since title changes don't touch the editor.
    try {
      const merged = mergePage(candidate.draft.base, candidate.draft, server)
      if (merged && await applyMergedContent(pageId, merged.content)) return merged
    } catch {
      // Fall back to manual resolution if the editor cannot display this page.
    }
    return null
  }

  function adoptMerge(pageId, candidate, merged, server) {
    clearScheduled(saveTimers, pageId)
    clearScheduled(retryTimers, pageId)
    clearScheduled(draftWriteTimers, pageId)
    queuedPayloads[pageId] = null
    setKnownUpdatedAt(pageId, server.updated_at)
    onMerged(pageId, merged, server)
    if (!detectSaveConflict(pageId, server, merged)) {
      maybeClearDraft(pageId, candidate.payloadKey)
      onStatusChange(pageId, SAVE_STATUS.SAVED)
      notifyPending()
      return
    }

    // One conditional retry. Another remote writer can still win this race.
    const payload = { ...merged, updated_at: new Date().toISOString() }
    schedule({ pageId, payload, payloadKey: JSON.stringify(merged), base: server })
    queuedPayloads[pageId].mergedOnce = true
    return flush(pageId)
  }

  function flush(pageId) {
    return save(pageId, false)
  }

  // Background saves share the same confirmation, retry and conflict handling.
  async function save(pageId, background) {
    if (!pageId || inFlight[pageId]) return
    const queued = queuedPayloads[pageId]
    if (!queued) {
      notifyPending()
      return
    }

    clearScheduled(saveTimers, pageId)
    if (draftWriteTimers[pageId]) {
      clearScheduled(draftWriteTimers, pageId)
      draftStorage.write(pageId, queued.draft)
    }
    queuedPayloads[pageId] = null
    inFlight[pageId] = true
    notifyPending()

    const { payload, payloadKey } = queued
    const knownTs = queued.draft.baseUpdatedAt
    // Keep this page locked through the conflict read. A failed read is
    // never evidence that the server accepted our write.
    let outcome
    let serverRow
    try {
      const dispatched = background && persistPageBeacon?.(pageId, payload, knownTs)
      // A dispatch alone cannot confirm a save. Keep the draft until the
      // response arrives, even if the browser is closed in the meantime.
      const delivered = dispatched && (await dispatched) === 'delivered'
      if (delivered) {
        outcome = { kind: 'ok', nextKnownTs: payload.updated_at }
      } else {
        const { data, error } = await persistPage(pageId, payload, knownTs)
        outcome = classifySaveResult({ data, error, knownTs })
      }
      if (outcome.kind === 'conflict') {
        serverRow = await fetchServerPage(pageId)
        if (!serverRow?.updated_at) throw new Error('Could not verify the server version')
      }
    } catch (error) {
      outcome = { kind: 'error', error }
    } finally {
      inFlight[pageId] = false
    }

    if (outcome.kind === 'conflict') {
      const candidate = queuedPayloads[pageId] ?? queued
      if (applyMergedContent && candidate.draft.base && !candidate.mergedOnce &&
          detectSaveConflict(pageId, serverRow, candidate.draft)) {
        inFlight[pageId] = true
        const merged = await prepareMerge(pageId, candidate, serverRow)
        inFlight[pageId] = false
        if (merged && (queuedPayloads[pageId] ?? queued) === candidate) {
          return adoptMerge(pageId, candidate, merged, serverRow)
        }
      }
      const latest = queuedPayloads[pageId] ?? queued
      const conflict = detectSaveConflict(pageId, serverRow, latest.draft)
      if (conflict) {
        clearScheduled(retryTimers, pageId)
        clearScheduled(saveTimers, pageId)
        clearScheduled(draftWriteTimers, pageId)
        draftStorage.write(pageId, latest.draft)
        queuedPayloads[pageId] = null
        onStatusChange(pageId, SAVE_STATUS.CONFLICT)
        onConflict(conflict)
        notifyPending()
        return
      }
      // The latest edit is already saved, possibly by a previous attempt.
      clearScheduled(saveTimers, pageId)
      queuedPayloads[pageId] = null
      setKnownUpdatedAt(pageId, serverRow.updated_at)
      clearScheduled(retryTimers, pageId)
      onSaved({ pageId, payload: serverRow, outcome: { kind: 'ok', nextKnownTs: serverRow.updated_at } })
      onStatusChange(pageId, SAVE_STATUS.SAVED)
      maybeClearDraft(pageId, latest.payloadKey)
      notifyPending()
      return
    } else if (outcome.kind === 'error') {
      queuedPayloads[pageId] ||= queued
      if (!retryTimers[pageId]) {
        retryTimers[pageId] = setTimeout(() => {
          retryTimers[pageId] = null
          void flush(pageId)
          notifyPending()
        }, RETRY_DELAY)
      }
      onError(outcome.error)
      onStatusChange(pageId, SAVE_STATUS.RETRYING)
      notifyPending()
      return
    } else if (outcome.nextKnownTs) {
      setKnownUpdatedAt(pageId, outcome.nextKnownTs)
      const next = queuedPayloads[pageId]
      if (next) {
        next.draft.baseUpdatedAt = outcome.nextKnownTs
        next.draft.base = { title: payload.title, content: payload.content }
        draftStorage.write(pageId, next.draft)
      }
    }

    clearScheduled(retryTimers, pageId)
    onSaved({ pageId, payload, outcome })
    if (!queuedPayloads[pageId]) onStatusChange(pageId, SAVE_STATUS.SAVED)
    maybeClearDraft(pageId, payloadKey)

    if (queuedPayloads[pageId]) setTimeout(() => void flush(pageId), 0)
    notifyPending()
  }

  const schedule = ({ pageId, payload, payloadKey, base }) => {
    const previous = queuedPayloads[pageId]?.draft
    const baseUpdatedAt = previous?.baseUpdatedAt ?? getKnownUpdatedAt(pageId)
    const snapshot = base ?? previous?.base ?? getBasePage(pageId, baseUpdatedAt)
    const draft = {
      title: payload.title,
      content: payload.content,
      ts: Date.parse(payload.updated_at) || Date.now(),
      baseUpdatedAt,
      base: snapshot && { title: snapshot.title, content: snapshot.content },
    }
    scheduleDraftWrite(pageId, draft, payloadKey)
    queuedPayloads[pageId] = { payload, payloadKey, draft }
    clearScheduled(saveTimers, pageId)
    clearScheduled(retryTimers, pageId)
    onStatusChange(pageId, SAVE_STATUS.SAVING)

    saveTimers[pageId] = setTimeout(() => {
      saveTimers[pageId] = null
      void flush(pageId)
      notifyPending()
    }, SAVE_DELAY)
    notifyPending()
  }

  const settleBeacon = (pageId) => beaconAcks[pageId] ?? Promise.resolve()

  const flushAll = () => {
    for (const [pageId, queued] of Object.entries(queuedPayloads)) {
      if (!queued) continue
      if (inFlight[pageId]) {
        clearScheduled(draftWriteTimers, pageId)
        draftStorage.write(pageId, queued.draft)
        continue
      }
      if (!saveTimers[pageId]) continue
      const ack = save(pageId, true).finally(() => {
        if (beaconAcks[pageId] === ack) delete beaconAcks[pageId]
      })
      beaconAcks[pageId] = ack
    }
    notifyPending()
  }

  const reset = () => {
    saveTimers = {}
    retryTimers = {}
    inFlight = {}
    queuedPayloads = {}
    draftWriteTimers = {}
    latestDraftKeys = {}
    beaconAcks = {}
    onPendingChange(false)
  }

  const dispose = () => {
    flushAll()
    Object.keys(retryTimers).forEach((pageId) => clearScheduled(retryTimers, pageId))
  }

  const discardConflict = (pageId) => {
    delete latestDraftKeys[pageId]
    clearScheduled(draftWriteTimers, pageId)
    clearScheduled(saveTimers, pageId)
    queuedPayloads[pageId] = null
    clearScheduled(retryTimers, pageId)
  }

  return {
    schedule,
    flush,
    flushAll,
    reset,
    dispose,
    hasPending,
    hasPendingForPage,
    hasLocalChanges,
    discardConflict,
    settleBeacon,
  }
}
