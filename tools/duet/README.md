# Duet connector and local preview (v7)

The read connector supplies page data and short-lived export receipts. The preview skill builds edits and renders locally. After review, a single save_changes request submits up to four page proposals. The database checks ownership, source versions and permissions before writing the batch in one transaction. A conflict requires fresh reads and renewed approval. Read back uncertain results before considering a retry. Image storage is separate and an interrupted commit can leave an unused upload.

## Build and test

Run npm ci at repository root, then from tools/duet run node build.mjs with Node 22.23 or newer. It builds the offline renderer, CSS and dependency notices from the app. Include those generated files when packaging the tracker-preview directory as a ZIP. Keep the directory at the archive root. Do not include the edge directory in the plugin.

Run node check.cjs, node test-draft.cjs, node test-ops.cjs and node test-v4.cjs inside tracker-preview. Inside edge run each of check.mjs, test-editor.mjs and test-document.mjs with node --experimental-strip-types. The SQL test uses temporary tables and rolls back. Run it only in an isolated test database with the tracker schema.

## Deployment

The edge directory contains a self-contained runtime snapshot with pinned copies of the reader helpers. Keep these synchronized when changing the app. On a fresh installation with the existing agent reader and document migrations, apply edge/migration.sql once then edge/editor-v7.sql. Skip already installed functions. Deploy edge/index.js with its runtime imports as tracker-duet-read. The handler authenticates x-api-key itself instead of requiring a gateway JWT. Keep privileged credentials exclusively on the server.

Use separate expiring reader and editor keys for /mcp and /edit. The /download route accepts single-use tickets. The editor trusts the client to attest user consent. Require interactive confirmation for save_changes in the client. Never commit credentials, real exports, transcripts or generated previews.
