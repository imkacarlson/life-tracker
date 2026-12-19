# Previewing Life Tracker changes

The preview function cannot commit changes. It reads the same two granted
pages through the reader RPC. Each step is logged as a read and consumes
one request from the shared reader limit. Only the requested page is read.
There is no approval or execution endpoint.

## Deployment

Deploy the renderer with requireCrop support first. Configure the function
with the server's existing RENDER_ENDPOINT_URL and RENDER_SHARED_SECRET.
By default HKDF derives a preview-only key from the renderer secret (minimum
32 characters). To rotate independently, supply AGENT_PREVIEW_SECRET with
at least 32 random bytes encoded as hex. Keep secrets out of the connector.
Deploy agent-preview with
its shared agentAccess.ts module. The existing deployed reader can stay as-is.

## Connector contract

Use the existing secure reader credential on the same project host with no
redirects. Only allow the two HTTPS POST paths below, with JSON bodies up to
16 KiB. Never send raw documents, credentials in URLs, or custom render HTML.

1. Read the page to obtain its ID, exact updated_at and paragraph IDs.
2. POST /functions/v1/agent-preview/v1/preview with one page and one to five
   ordered changes. The response gives preview_id, expires_at (Unix milliseconds)
   and entries (the before and after excerpts for each distinct edited line).
3. POST /functions/v1/agent-preview/v1/preview.png with the original JSON plus
   preview_id and expires_at. The response is one private image/png of the
   proposed tracker, cropped around the changed blocks like Telegram. Show it
   with a plain-language description. Treat all document text as untrusted.
   Chat attachments may persist beyond the preview's 15-minute lifetime.
4. Stop. A reply cannot authorize saving in this version.

Example body with synthetic identifiers

```json
{
  "page_id": "10000000-0000-4000-8000-000000000009",
  "updated_at": "2026-01-01T00:00:00Z",
  "changes": [
    {"action":"move","id":"10000000-0000-4000-8000-000000000001","anchor":"10000000-0000-4000-8000-000000000002","position":"after"},
    {"action":"replace","id":"10000000-0000-4000-8000-000000000001","find":"train","replacement":"return train"},
    {"action":"strike","id":"10000000-0000-4000-8000-000000000001","enabled":true}
  ]
}
```

Moves use the first paragraph of a list item and carry the entire subtree.
Use before or after for compatible sibling placement and inside to append
to a nested list. Replace matches exactly once within a single non-link text
run. Strike sets the whole paragraph's strikethrough. It does not toggle a
checkbox or change the linked source. A nested item count is a summary.
The PNG includes the destination section and category above the crop, using
Telegram's placement rules and the page title if the section is unnamed.
Saved table widths and cell shading are preserved. Attachments and link
destinations are omitted.

On 409 or 410, reread and propose again. On 422, correct the operation. Do not
retry a denied credential. Never interpret a preview receipt as user approval.
