// A small stand-in for Supabase, used only by the browser checks.
//
// It keeps everything in memory, answers only on this computer, and forgets it
// all when it stops. It understands just the requests the app makes today. If
// the app starts using something new, it answers with an error that says what is
// missing, so add it here then.
import http from 'node:http'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'

export const FAKE_SUPABASE_PORT = 54399
export const FAKE_SUPABASE_URL = `http://127.0.0.1:${FAKE_SUPABASE_PORT}`
export const FAKE_SUPABASE_KEY = 'fake-key'

const tables = { notebooks: [], sections: [], pages: [], settings: [], custom_dictionary: [] }

// What the real database fills in when the app leaves a column out.
const DEFAULTS = {
  sections: { color: null, sort_order: null },
  pages: { content: null, sort_order: null, is_tracker_page: false },
  settings: { daily_template_content: null, sports_scores_enabled: true },
}

// Deleting a notebook deletes its sections, and so on.
const CHILDREN = { notebooks: ['sections', 'notebook_id'], sections: ['pages', 'section_id'] }

// Every save gets a later time than the one before. The app compares these times
// to notice that another device changed a page.
let lastTime = 0
const nextTime = () => {
  lastTime = Math.max(lastTime + 1, Date.now())
  return new Date(lastTime).toISOString().replace('Z', '000+00:00')
}

/** The user id inside a sign-in token. Each check signs in as its own user. */
const userIdFrom = (request) => {
  const payload = request.headers.authorization?.split('.')[1]
  return payload ? JSON.parse(Buffer.from(payload, 'base64url')).sub : null
}

/** Does this value pass a filter such as `eq.5` or `in.(1,2)`? */
const passesFilter = (value, filter) => {
  const [, operator, wanted] = filter.match(/^(\w+)\.(.*)$/s) ?? []
  if (operator === 'eq') return String(value) === wanted
  if (operator === 'in') return wanted.slice(1, -1).split(',').includes(String(value))
  throw new Error(`filter "${filter}"`)
}

/** Sort by something like `sort_order.asc.nullslast,updated_at.desc`. */
const sortRows = (rows, order) => {
  const columns = order.split(',').map((part) => part.split('.'))
  return [...rows].sort((a, b) => {
    for (const [column, ...options] of columns) {
      const [x, y] = [a[column], b[column]]
      if (x === y) continue
      if (x === null || y === null) {
        return (x === null) === options.includes('nullsfirst') ? -1 : 1
      }
      return x > y === options.includes('desc') ? -1 : 1
    }
    return 0
  })
}

const insertRows = (table, rows, userId) =>
  [rows].flat().map((row) => {
    const time = nextTime()
    const saved = {
      id: randomUUID(),
      user_id: userId,
      created_at: time,
      updated_at: time,
      ...DEFAULTS[table],
      ...row,
    }
    tables[table].push(saved)
    return saved
  })

const deleteRows = (table, rows) => {
  const ids = rows.map((row) => row.id)
  tables[table] = tables[table].filter((row) => !ids.includes(row.id))
  if (!CHILDREN[table]) return
  const [childTable, parentColumn] = CHILDREN[table]
  deleteRows(childTable, tables[childTable].filter((row) => ids.includes(row[parentColumn])))
}

/** Answer one request about a table. Returns [status code, answer]. */
const answer = (request, url, body) => {
  const table = url.pathname.match(/^\/rest\/v1\/(\w+)$/)?.[1]
  if (!tables[table]) throw new Error(`address "${url.pathname}"`)

  const userId = userIdFrom(request)
  const { select = '*', order, limit, offset = 0, columns: _columns, ...filters } =
    Object.fromEntries(url.searchParams)

  let rows = tables[table].filter(
    (row) =>
      row.user_id === userId &&
      Object.entries(filters).every(([column, filter]) => passesFilter(row[column], filter)),
  )

  if (request.method === 'POST') rows = insertRows(table, body, userId)
  else if (request.method === 'PATCH') {
    rows.forEach((row) => Object.assign(row, body, { updated_at: nextTime() }))
  } else if (request.method === 'DELETE') deleteRows(table, rows)
  else if (request.method !== 'GET') throw new Error(`method "${request.method}"`)

  const wantsRows = request.method === 'GET' || request.headers.prefer?.includes('representation')
  if (!wantsRows) return [204]

  if (order) rows = sortRows(rows, order)
  if (limit) rows = rows.slice(Number(offset), Number(offset) + Number(limit))
  // Links look up a page together with its section. Everything else gets whole
  // rows, which hold at least the columns that were asked for.
  if (select.includes('sections!inner')) {
    rows = rows.map((row) => ({
      ...row,
      sections: tables.sections.find((section) => section.id === row.section_id),
    }))
  }

  const wantsOneRow = request.headers.accept?.includes('vnd.pgrst.object')
  if (!wantsOneRow) return [200, rows]
  if (rows.length === 1) return [200, rows[0]]
  return [406, { code: 'PGRST116', message: `Expected one row, found ${rows.length}` }]
}

const server = http.createServer(async (request, response) => {
  const send = (status, data) => {
    response.writeHead(status, {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*',
      'access-control-allow-methods': '*',
      'content-type': 'application/json',
    })
    response.end(data === undefined ? undefined : JSON.stringify(data))
  }

  if (request.method === 'OPTIONS') return send(204)
  const url = new URL(request.url, FAKE_SUPABASE_URL)
  if (url.pathname === '/ready') return send(200, 'ready')

  try {
    const chunks = await request.toArray()
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : undefined
    send(...answer(request, url, body))
  } catch (error) {
    const message = `The fake Supabase doesn't know this: ${error.message}`
    console.error(message)
    send(501, { message })
  }
})

// Never hang up on an idle connection. By default that happens after 5 seconds,
// and a request sent at that very moment would fail for no good reason.
server.keepAliveTimeout = 0

// Start only when run as a program, not when the addresses above are imported.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.listen(FAKE_SUPABASE_PORT, '127.0.0.1')
}
