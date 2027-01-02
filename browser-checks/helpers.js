// What the browser checks share: made-up pages, a signed-in app to click
// through, and "another device" that changes the same pages.
import { randomUUID } from 'node:crypto'
import { test as base, expect } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { FAKE_SUPABASE_KEY, FAKE_SUPABASE_URL } from './fake-supabase.js'

export { expect }

// ---------- Page content ----------

/** One line of text. `link` turns the text into a link. */
export const line = (text, { id = randomUUID(), link } = {}) => ({
  type: 'paragraph',
  attrs: { id },
  content: [
    { type: 'text', text, ...(link && { marks: [{ type: 'link', attrs: { href: link } }] }) },
  ],
})

/** "Line 1", "Line 2" and so on, to make a page long enough to scroll. */
export const lines = (count) => Array.from({ length: count }, (_, i) => line(`Line ${i + 1}`))

export const bulletList = (...texts) => ({
  type: 'bulletList',
  attrs: { id: randomUUID() },
  content: texts.map((text) => ({ type: 'listItem', content: [line(text)] })),
})

const documentOf = (content) => ({ type: 'doc', content })

/** All the words in a saved page, one line of text per line. */
const wordsIn = (node) => {
  if (node.type === 'text') return node.text
  return (node.content ?? []).map(wordsIn).join(node.type === 'paragraph' ? '' : '\n')
}

// ---------- Signing in ----------

const encode = (data) => Buffer.from(JSON.stringify(data)).toString('base64url')
const inOneDay = () => Math.floor(Date.now() / 1000) + 24 * 60 * 60
const tokenFor = (userId) => `${encode({})}.${encode({ sub: userId, exp: inOneDay() })}.fake`

/** What the browser remembers about someone who already signed in. */
const signedInBrowser = (userId, appUrl) => {
  const session = {
    access_token: tokenFor(userId),
    refresh_token: 'fake',
    token_type: 'bearer',
    expires_at: inOneDay(),
    user: { id: userId, email: 'someone@example.test' },
  }
  const remembered = { name: 'sb-127-auth-token', value: JSON.stringify(session) }
  return { cookies: [], origins: [{ origin: appUrl, localStorage: [remembered] }] }
}

// ---------- Live updates ----------

/**
 * Supabase tells an open app about changes over a live connection. This stands
 * in for it. Gives back a function that announces a changed page.
 */
const fakeLiveUpdates = async (page) => {
  const listening = new Map()

  await page.routeWebSocket(/\/realtime\//, (socket) => {
    socket.onMessage((message) => {
      const [joinRef, ref, topic, event, payload] = JSON.parse(message)
      const response = {}
      if (event === 'phx_join') {
        response.postgres_changes = payload.config.postgres_changes.map((change, index) => ({
          ...change,
          id: index + 1,
        }))
        listening.set(topic, socket)
      }
      if (event === 'phx_leave') listening.delete(topic)
      socket.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response }]))
    })
  })

  return async (row) => {
    const topic = `realtime:page:${row.id}`
    await expect.poll(() => listening.has(topic), 'the app listens for changes').toBe(true)
    const columns = Object.keys(row).map((name) => ({ name, type: 'text' }))
    const data = { type: 'UPDATE', schema: 'public', table: 'pages', columns, record: row, old_record: {} }
    listening.get(topic).send(JSON.stringify([null, null, topic, 'postgres_changes', { ids: [1], data }]))
  }
}

// ---------- Using the app ----------

/** The app as the person using it sees it. */
const createApp = (page, isPhone) => {
  const editor = page.locator('.ProseMirror')
  const panel = page.locator('.editor-panel')
  const press = (target) => (isPhone ? target.tap() : target.click())

  const app = {
    page,
    editor,
    press,
    notice: page.locator('.notice'),
    saveStatus: page.locator('.status-row'),

    /** Wait until this page is the one on screen and ready to use. */
    async expectOpen(target) {
      await expect(panel).toHaveAttribute('data-editor-page-id', target.id)
      await expect(panel).toHaveAttribute('data-editor-ready', 'true')
      await expect(page.locator('.title-input')).toHaveValue(target.title)
    },

    /** Start the app on this page. */
    async open(target) {
      await page.goto(`/${target.hash}`)
      await app.expectOpen(target)
    },

    async openSidebar() {
      if (isPhone) await press(page.getByRole('button', { name: 'Open navigation sidebar' }))
    },

    /** Choose another page in the sidebar. */
    async switchTo(target) {
      await app.openSidebar()
      await press(page.getByRole('treeitem', { name: target.title }))
      await app.expectOpen(target)
    },

    async putCursorAfter(text) {
      await press(editor.getByText(text, { exact: true }))
      await page.keyboard.press('End')
    },

    /** Type where the cursor already is, without clicking anywhere first. */
    async keepTyping(text) {
      await editor.evaluate((element) => element.focus({ preventScroll: true }))
      await page.keyboard.type(text)
    },

    scrollTo: (top) => panel.evaluate((element, y) => element.scrollTo(0, y), top),
    scrolledTo: () => panel.evaluate((element) => element.scrollTop),

    /** Still at this spot? Less than half a line either way doesn't count. */
    async expectScrolledTo(top) {
      await expect.poll(async () => Math.abs((await app.scrolledTo()) - top)).toBeLessThan(10)
    },

    /** Switch to another app or window for a moment, then come back. */
    async leaveAndComeBack() {
      for (const state of ['hidden', 'visible']) {
        await page.evaluate((visibility) => {
          Object.defineProperty(document, 'visibilityState', { value: visibility, configurable: true })
          document.dispatchEvent(new Event('visibilitychange'))
        }, state)
        await page.waitForTimeout(500)
      }
    },
  }
  return app
}

// ---------- What each check starts with ----------

export const test = base.extend({
  // Everyone sees only their own rows, so a made-up user per check keeps the
  // checks apart while they run side by side.
  userId: async ({}, use) => use(randomUUID()),
  storageState: async ({ userId, baseURL }, use) => use(signedInBrowser(userId, baseURL)),

  database: async ({ userId }, use) => {
    const client = createClient(FAKE_SUPABASE_URL, FAKE_SUPABASE_KEY, {
      global: { headers: { Authorization: `Bearer ${tokenFor(userId)}` } },
      auth: { persistSession: false },
    })
    await use(async (query) => {
      const { data, error } = await query(client)
      if (error) throw new Error(error.message)
      return data
    })
  },

  /** An empty notebook. `addSection` and `addPage` fill it. */
  notebook: async ({ database }, use) => {
    const insert = (table, row) => database((db) => db.from(table).insert(row).select().single())
    const { id } = await insert('notebooks', { title: 'Notebook', sort_order: 1 })
    let order = 0

    const addSection = async (title) => {
      const section = await insert('sections', { notebook_id: id, title, sort_order: ++order })
      const addPage = async (pageTitle, content, options) => {
        const row = await insert('pages', {
          section_id: section.id,
          title: pageTitle,
          content: documentOf(content),
          sort_order: ++order,
          ...options,
        })
        return { ...row, hash: `#nb=${id}&sec=${section.id}&pg=${row.id}` }
      }
      return { ...section, addPage }
    }
    await use({ addSection, addPage: (await addSection('Section')).addPage })
  },

  // Always on, because the app connects as soon as it opens.
  liveUpdates: [async ({ page }, use) => use(await fakeLiveUpdates(page)), { auto: true }],

  app: async ({ page, isMobile }, use) => {
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    // Nothing may reach the internet from here, not even for fonts.
    await page.route((url) => url.hostname !== '127.0.0.1', (route) => route.abort())
    await use(createApp(page, isMobile))
    expect(errors, 'the app ran without errors').toEqual([])
  },

  /** The same pages as seen from somewhere else, such as Muse, Duet or a phone. */
  otherDevice: async ({ database, liveUpdates }, use) => {
    const read = (target) =>
      database((db) => db.from('pages').select('content').eq('id', target.id).single())
    // Changes only these words, as Muse and Duet do. The other lines keep their ids.
    const changeWords = async (target, from, to) => {
      const { content } = await read(target)
      const changed = JSON.parse(JSON.stringify(content).replace(from, to))
      return database((db) =>
        db.from('pages').update({ content: changed }).eq('id', target.id).select().single(),
      )
    }
    await use({
      /** The words the server has for a page right now. */
      wordsOn: async (target) => wordsIn((await read(target)).content),
      /** Change a page, which the open app hears about at once. */
      changeWords: async (...change) => liveUpdates(await changeWords(...change)),
      /** Change a page without the open app hearing about it. */
      changeWordsQuietly: changeWords,
      deletePage: (target) => database((db) => db.from('pages').delete().eq('id', target.id)),
    })
  },
})
