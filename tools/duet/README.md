# Duet connector and local preview (v7)

The read connector supplies page data and short-lived export receipts. The preview skill builds edits and renders locally. After review, a single save_changes request submits up to four page proposals. The database checks ownership, source versions and permissions before writing the batch in one transaction. A conflict requires fresh reads and renewed approval. Read back uncertain results before considering a retry. Image storage is separate and an interrupted commit can leave an unused upload.

## Approval text

save_changes takes plain English, not JSON, because the person approving reads that string. tracker-preview/readable.mjs writes the text and reads it back, and approvalText in workflow.mjs is the entry point. A short example:

```
Life Tracker changes

Page: "January 2027 Tracker"

1. Add "Get some Gatorade" with date "12/30" after "Research a show" (#1)

2. Check off "Call Bob" (#2)

---
For the connector only, nothing to review below
Page: <page id> version <updated_at>, line edits
#1: <line id>
#2: <line id>
Check: <code>
```

Table box colors read as Shade the ASAP box under "December 29, 2026" gray (#1), or Clear the shading of the same box. The operation is setCellStyle, limited to the background of one cell. Boxes with the same name under one heading also show their row, column and table number.

The server parses the text, applies the changes, then writes the text again from the saved page. It saves only if the two are identical, so quoted lines cannot misdescribe the edit. The check code catches copying mistakes. It is not a signature. In inserted blocks, {12/30|highlight cyan} is styled text, {} marks an edge that would be invisible, and a backslash escapes braces.

The server still accepts the earlier JSON proposals so older skill copies keep working. Once no copy sends JSON, that branch in edge/index.js can go.

## Build and test

Run npm ci at repository root, then from tools/duet run node build.mjs with Node 22.23 or newer. It builds the offline renderer, CSS and dependency notices from the app. Include those generated files when packaging the tracker-preview directory as a ZIP. Keep the directory at the archive root. Do not include the edge directory in the plugin.

Run node check.cjs, node test-draft.cjs, node test-ops.cjs and node test-v4.cjs inside tracker-preview. Inside edge run each of check.mjs, test-editor.mjs, test-document.mjs and test-readable.mjs (add --show to print sample approval texts) with node --experimental-strip-types. The SQL test uses temporary tables and rolls back. Run it only in an isolated test database with the tracker schema.

## Deployment

The edge directory contains a self-contained runtime snapshot with pinned copies of the reader helpers. Keep these synchronized when changing the app. On a fresh installation with the existing agent reader and document migrations, apply edge/migration.sql once then edge/editor-v7.sql. Skip already installed functions. Deploy edge/index.js with its runtime imports as tracker-duet-read. The handler authenticates x-api-key itself instead of requiring a gateway JWT. Keep privileged credentials exclusively on the server.

Use separate expiring reader and editor keys for /mcp and /edit. The /download route accepts single-use tickets. The editor trusts the client to attest user consent. Require interactive confirmation for save_changes in the client. Never commit credentials, real exports, transcripts or generated previews.
