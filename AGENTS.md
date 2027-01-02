# AGENTS.md

## Project Overview

Building a personal task/notes tracker web app to replace OneNote. Single-user app accessed via browser on laptop and Android phone.

## Tech Stack

- **Frontend:** React with Vite
- **Backend/Database:** Supabase (Postgres + Auth + Realtime)
- **Rich Text Editor:** Tiptap (ProseMirror-based)
- **Hosting:** Vercel
- **AI:** AI Daily, through the `generate-daily` edge function

## How It Is Used

- Notes live in **notebooks > sections > pages**. Each page is one rich text document (Tiptap JSON in `pages.content`).
- Tasks live in monthly tracker pages. Crossing a task off means striking it through.
- Most day-to-day reading and editing happens by voice through the Muse and Duet connectors (`supabase/functions/agent-*`, `api/render-preview.js`, `tools/duet/`). The web and phone app is mainly for looking through notebooks by hand.
- AI Daily builds a daily list from the page marked as the daily source (`is_tracker_page`) plus the template in Settings. Duet uses both of those too.

Keep those connectors working when changing the editor schema, `templateHelpers.js`, or `base.css` / `editor.css` (the preview images use those two stylesheets).

## Code Style Preferences

- Keep code simple and readable - user is not experienced in JavaScript/React
- Prefer clear patterns over clever abstractions
- Comment non-obvious logic
- Break components into separate files when they get large (e.g., Toolbar, Sidebar, Editor should be separate components)
- This is a personal project - working beats perfect

## Modularization & Growth Control

- Build and maintain code like a well-organized senior engineer: clear ownership, clear boundaries, minimal coupling.
- Keep each file focused on one primary responsibility. If a file starts mixing rendering, async data, persistence, and feature orchestration, split it before adding more logic.
- When editing an existing large file, do not increase responsibility sprawl. Prefer extracting helpers/hooks/subcomponents first, then add the new behavior.
- Preserve external contracts during refactors (component props, hook return shapes, utility signatures) so behavior does not break while internals are reorganized.
- Favor incremental extraction in the same change instead of deferring cleanup.
- Keep styles organized by concern (base/layout/editor/toolbar/modal/responsive) rather than adding everything to one stylesheet.
- For hotspot-file changes, include a short checklist in your summary:
  - What concern was added/changed
  - What was extracted (or why extraction was not needed)
  - What regression checks were run

## Testing

**Vitest** unit tests cover pure logic. A small set of **browser checks** covers the few flows that have really broken or could lose writing. Both run on every PR. Check other UI changes by hand or with the Playwright MCP server.

### Unit tests (Vitest)

Unit tests live in `src/utils/__tests__/`. They cover pure functions that take plain JS objects and return plain JS objects — no DOM, no jsdom needed.

- `contentHelpers.test.js` — normalizeContent, collectStoragePaths, sanitizeContentForSave
- `imageCleanup.test.js` — collectAllImagePaths
- `navigationHelpers.test.js` — buildHash, parseDeepLink
- `listHelpers.test.js` — getListDepthAt, getListItemTypeAt (uses real ProseMirror Schema/EditorState)
- `draftHelpers.test.js` — detectConflict

**When to write a unit test:** If the function takes plain JS objects (or ProseMirror state) and returns data without requiring a browser or Tiptap editor view — unit test it.

### Browser checks (Playwright)

`browser-checks/` holds 12 checks that click through the built app in Chrome, at laptop and phone size. They talk to `fake-supabase.js`, a small in-memory stand-in, so they need no account, secrets or internet, and never touch real data.

Keep this set small. It replaced a large end-to-end suite that was slow and broke with every redesign:

- Add a check only after a real bug, or for something that could lose writing. Formatting, colors, menus and layout don't belong here.
- The whole set should finish in about two minutes on GitHub.
- There are no retries. A check that fails at random gets fixed or deleted.
- Check what the person sees (words on screen, what got saved), not class names or exact pixels.
- Before trusting a new check, break the app on purpose and see it fail.

If the app starts using something new from Supabase, the fake answers with an error that names what is missing. Add it there.

### ProseMirror boundary

Functions inside React hooks that use ProseMirror `EditorState` should be extracted into standalone util files (e.g., `src/utils/listHelpers.js`) and unit-tested with real ProseMirror state objects constructed via `@tiptap/pm/model` + `@tiptap/pm/state`. No jsdom needed — ProseMirror's state layer is pure JS.

### Edge function shared code (`supabase/functions/_shared/`)

Logic used by more than one edge function lives in `supabase/functions/_shared/`. The leading underscore is the Supabase CLI convention for non-deployed shared code — the CLI bundles it into every importing function. Prefer this over a peer-function reach-in (`../generate-daily/foo.ts`).

**House rule for every module in `_shared/`:** zero `jsr:` / `npm:` / `https://` imports and zero top-level `Deno.*`. That is what lets Vitest import them directly. Anything needing an env var takes it as a parameter. Their `*.test.ts` files sit alongside them and are picked up by `vitest.config.js`'s glob.

## Commands

- `npm run dev` - Start dev server (binds to 0.0.0.0 — accessible from phone on same network)
- `npm run build` - Production build
- `npm run test:unit` - Run Vitest unit tests
- `npm run test:browser` - Run the browser checks (uses the installed Chrome)

## MCP Servers

`.mcp.json` is gitignored. Each machine needs its own copy. Required servers:

**Supabase** (project management, database queries):
```json
{
  "supabase": {
    "type": "http",
    "url": "https://mcp.supabase.com/mcp?project_ref=ogzpgnxmcifaqliuxxzu"
  }
}
```

**Playwright** (browser automation for fix-and-verify skill):
```json
{
  "playwright": {
    "command": "npx",
    "args": ["@playwright/mcp@latest"]
  }
}
```

New machine setup: create `.mcp.json` at the project root with both entries above inside `{ "mcpServers": { ... } }`.

## Design System
Always read DESIGN.md before making any visual or UI decisions.
All font choices, colors, spacing, and aesthetic direction are defined there.
Do not deviate without explicit user approval.
In QA mode, flag any code that doesn't match DESIGN.md.
