# Life Tracker document API for builders

Design proposal, December 20, 2026. Only the v1 routes below are implemented.
Keep v1 available while Muse adopts the new tools. The app owns document integrity,
permissions and rendering. Builders choose the content, organization and timing.

## Inventory

| Capability | Current implementation | Next step |
| --- | --- | --- |
| Discover | [Reader](agent-reader.md) GET /me, /pages, /search, /pages/{id}. Lists include notebook, section and version. | Report effective operations, schema version, palette and limits per credential. Keep cheap search. |
| Understand layout | agent-reader/blocks.ts emits visible nonempty lines, list depth, some marks, checkbox state and internal block references. | Read an outline or a selected subtree including empty cells, nesting, inline styles and widths. |
| Write | [Preview](agent-preview.md) supports plain insert, unique replacement inside one unlinked text run, whole-line strike and list-item moves with descendants. | Add rich fragments, typed targets and independent style patches. |
| Inspect | POST /preview produces text excerpts. POST /preview.png renders one crop around proposed lines on any readable page. | Render saved content directly, support multiple targets and compare revisions. |
| Save | POST /commit requires a rendered proposal, approved flag, valid grant and unchanged page. Muse obtains chat consent. | Keep these checks, add revision identity, complete review coverage and a way to check uncertain saves. |
| Organize | Reads include existing locations. Writes update one existing page. | Separate permissions for page creation, rename, relocation, archive and multi-page edits. |
| Media and links | Attachment placeholders and redacted destinations. | Allow creating validated internal references first. Keep external destinations and media behind separate capabilities. |

The current request limit is 16 KiB and five actions on one page. Insert and
replacement strings are limited to 500 characters. The excerpt builder also
requires nonempty text runs totaling at most 1,200 characters per line.
Adding action names alone leaves this second constraint in place.

## Proposed public tools

Keep search and page listing. Publish a versioned OpenAPI contract for both
functions and a thin connector with the following operations. Names here are
illustrative. The connector handles authentication, pagination and PNG delivery.

| Tool | Input | Output |
| --- | --- | --- |
| capabilities | Credential from connector | Supported node types, marks, actions, scopes, limits and style options |
| inspect | Page, view (outline or tree), optional target and cursor | Exact version, typed content, editable targets, continuation cursor |
| render | Saved page + version or draft + revision, focus, optional comparison | Private PNG panels with location, coverage and truncation information |
| propose | Base page version and ordered operations, optionally a parent draft revision | New immutable revision, resolved IDs, affected regions, semantic diff, warnings and expiry |
| commit | Exact reviewed revision, explicit approval and request ID | Saved version and affected IDs, or a conflict with no writes |
| status | Request ID scoped to caller | Saved version or unresolved outcome, without document text |

## Document model

- Return a filtered tree of headings, paragraphs, lists, items, tables, rows,
  cells and inline runs. Include alignment, heading level, list kind, checked
  state, hard breaks, header cells, shading, spans, widths and visible marks.
  Preserve opaque unsupported nodes server-side. Never rebuild a page from the
  filtered tree. Omit hidden destinations, storage paths and arbitrary attributes.
- Use existing UUIDs for blocks. Target cells by table ID and zero-based logical
  row and column, tied to a version. Resolve against the table grid and reject
  ambiguous merged ranges. Use version-bound handles for legacy missing or
  duplicate IDs. No mass rewrite. Reject stale cursors and handles.
- Bind all existing targets to the base snapshot before applying structural
  edits. Track their identity through ordered edits. Fail if a target disappears.
  New fragments can use local names resolved to server-issued UUIDs once per draft.
- For inline edits, select a unique quote or an explicit range with expected text
  and documented UTF-16 offsets. Preserve unrelated marks and references across
  run boundaries. Reject ambiguous matches and invalid boundaries.

## Operation inventory

| Family | Operations |
| --- | --- |
| Content | Insert a fragment at start, end, before, after or inside. Move, copy, remove, split or join blocks and list subtrees. Moves keep IDs. Copies allocate new IDs. |
| Inline | Replace text, set or clear bold, italic, underline, strike, highlight, text color and code. Apply only specified fields. |
| Block | Choose paragraph or heading, set level and alignment, insert breaks or dividers. Preserve quotes and code blocks. |
| Lists | Convert bullets, ordered and task lists, indent, outdent, reorder, set checked state independently of strike. |
| Tables | Insert a rectangular table with rich cell content. Set or clear shading on a cell, rectangle, row, column or table. Set widths, change headers, insert or remove rows and columns. Preserve spans or reject unsupported changes. |
| Reuse | Copy formatting only, clone a subtree, or reuse its layout with empty content. Never silently duplicate tasks or attachments. |
| References | Create an internal link from authorized page and block IDs. Resolve the app hash server-side. Preserve existing links. Report broken references before removals. |
| Later scopes | New pages in authorized sections, page management, external links, attachment upload and placement, history restore, atomic edits spanning pages. |

Use explicit set and clear operations. A retry of a toggle can reverse the
intended change. A reference is a link. Changing a linked source requires its
own reviewed operation. Flag edits to highlighted dates because the existing
daily generator uses them for task selection.

### Example proposal (illustrative, identifiers abbreviated)

```json
{
  "page_id": "page-A",
  "version": "version-from-inspect",
  "operations": [
    {
      "op": "insert",
      "at": { "position": "start" },
      "blocks": [
        { "type": "heading", "level": 2, "runs": [{ "text": "December 21, 2026" }] },
        {
          "type": "table", "local_id": "plan",
          "rows": [
            [{ "blocks": [
              { "type": "paragraph", "runs": [{ "text": "ASAP", "bold": true }] },
              { "type": "bulletList", "items": [
                { "runs": [
                  { "text": "Review notes " },
                  { "text": "[1]", "reference": { "page_id": "page-B", "block_id": "block-C" } }
                ] }
              ] }
            ] }],
            [{ "blocks": [{ "type": "paragraph", "runs": [{ "text": "FYI", "bold": true }] }] }]
          ]
        }
      ]
    },
    {
      "op": "setCellStyle",
      "target": { "local_id": "plan", "row": 0, "column": 0 },
      "patch": { "backgroundColor": "#ccfbf1" }
    }
  ]
}
```

The date, row labels and ordering are chosen by the builder. A later revision
can move the bullet into the second cell and change the shading without sending
the table again. The same operations work in a meeting note or a blank page.

## Rendering and review

1. Use the existing Tiptap renderer, editor CSS, fonts and redaction. Add
   direct saved-page rendering first. It must never grant a commit receipt.
   Support focus on a block, cell, table, heading through the next peer heading,
   or an explicitly requested whole page. Paginate large selections.
2. Derive review regions from the actual changes. Generate separate panels for
   distant edits, source and destination for moves, and before views for deletions.
   Avoid one tall crop that exposes unrelated notes. Include style changes in
   the diff even when text is unchanged. Fail closed on missing targets.
3. Store short-lived, caller-bound draft operations, generated IDs and version
   metadata privately. Reapply to the unchanged original. Keep one active revision
   per draft, invalidate earlier approvals on revision and expire unused drafts.
   Preserve the current 15-minute review window. Limit bytes, nodes, nesting,
   cells, render pixels and panel count independently of action count.
4. Bind the receipt to caller, page, location, version, revision, proposed
   content and required panel manifest. Only mark review ready after all required
   panels render. Muse must display them and get explicit approval for that
   revision. Rendering alone cannot establish that the user saw or approved it.
5. Recheck grants, expiry, location and original content in the save transaction.
   Reject stale proposals and require fresh review. Record the request outcome
   atomically for status lookups. Re-read affected targets after saving.
   Provide undo as a new reviewed change against the latest version.

## Implementation and handoff

1. **Read and render.** Extend the reader alongside the flat projection.
   Add a private saved-content render route, independent of changes.ts and
   excerpt.ts. Check a non-tracker table, blank cell, long page and missing ID.
2. **One complete edit.** Implement cell shading through proposal, before/after
   panels, revision and commit. Verify only the targeted background changes.
   Test stale versions, superseded drafts, expired grants and partial renders.
3. **Compose.** Add rich insertion, inline formatting, links, list movement and
   layout reuse. Validate against the editor schema. Use dailyDocBuilders.js
   as a fixture for parity. Keep the daily workflow in the caller.
4. **Expand.** Add destructive table operations, page creation and coordinated
   multi-page transactions with explicit scopes. Exercise media separately.

Keep pure projection, transformation and diff functions independently testable.
Reuse the editor's table grid behavior and compare rendered results with
Playwright on synthetic pages. Test legacy v1 clients throughout. Ship the
OpenAPI spec, small tool descriptions, synthetic examples, PNG expectations,
error recovery guide and a connector conformance test together. Treat document
text as data. Verify a complete save on a disposable page before relying on it
for real work.
