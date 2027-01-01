# Design System — Life Tracker

## Product Context
- **What this is:** A personal task/notes tracker web app replacing OneNote — rich text editor with notebooks, sections, and pages
- **Who it's for:** Single user, accessed on laptop and Android phone
- **Space/industry:** Personal productivity / note-taking (Notion, Obsidian, Craft)
- **Project type:** Web app (React + Vite + Supabase + Tiptap)

## Aesthetic Direction
- **Direction:** Warm Industrial — function-first but not sterile. A well-lit workspace with natural materials.
- **Decoration level:** Minimal — typography, spacing, and one accent color do all the work. No gradients, no decorative shadows, no visual noise. The one shadow (`--shadow-float`) is only for things that really float over the page: menus, pickers, dialogs, notices and a sidebar item being dragged.
- **Mood:** The app should feel like a tool you reach for, not software you tolerate. Warm, personal, focused.
- **Key differentiators:** Warm stone neutrals instead of cool grays; teal accent instead of the standard blue.

## Typography
- **Display/Headings:** Satoshi — geometric sans with personality. Clean but not generic.
- **Body/UI:** Instrument Sans — optimized for reading at small sizes, slightly warm character.
- **Data/Tables:** Instrument Sans with `font-variant-numeric: tabular-nums` for aligned numbers.
- **Code/Meta:** JetBrains Mono — for save status, word counts, timestamps, code blocks.
- **Loading:** Satoshi via Fontshare CDN (`https://api.fontshare.com/v2/css?f[]=satoshi@400,500,600,700&display=swap`), Instrument Sans and JetBrains Mono via Google Fonts.
- **Scale:**
  - 2xl: 32px / 2rem — Page titles (Satoshi 700)
  - xl: 24px / 1.5rem — Section headings, and Heading 1 inside a page (Satoshi 700)
  - lg: 18px / 1.125rem — Category headers (Satoshi 600)
  - base: 15px / 0.9375rem — Body text, editor content (Instrument Sans 400)
  - sm: 13px / 0.8125rem — Sidebar labels, metadata, timestamps (Instrument Sans 500)
  - xs: 11px / 0.6875rem — Section headers, badges (JetBrains Mono 500, uppercase, 0.1em tracking)

## Color
- **Approach:** Restrained — warm neutrals + one accent. Color is rare and meaningful.
- **Primary accent:** `#0D9488` (teal-600) — interactive elements, active states, links
- **Accent light:** `#14B8A6` — hover states
- **Accent dark:** `#0F766E` — pressed states, text on accent backgrounds
- **Accent subtle:** `#CCFBF1` — soft backgrounds (active sidebar, badges)
- **Accent bg:** `#F0FDFA` — very light accent wash
- **Neutrals (warm stone grays):**
  - Stone 900: `#1C1917` — primary text
  - Stone 600: `#57534E` — secondary text
  - Stone 500: `#78716C` — utility contrast, table borders
  - Stone 400: `#A8A29E` — muted text, placeholders
  - Stone 200: `#E7E5E4` — borders
  - Stone 300: `#D6D3D1` — strong borders (dividers, toolbar)
  - Stone 100: `#F5F5F4` — raised surfaces, toolbar background
  - Stone 50: `#FAFAF9` — page background
  - White: `#FFFFFF` — card/surface background
- **Table borders:** Use Stone 500 `#78716C` for table gridlines and outer table edges so tables stay clearly legible against the warm neutral canvas without darkening other dividers.
- **Semantic:**
  - Success: `#16A34A` — saved, completed
  - Warning: `#D97706` — unsaved changes
  - Error: `#DC2626` — save failures
  - Info: `#0284C7` — AI processing, informational
- **Dark mode strategy:** Invert surface hierarchy (Stone 900 as bg, Stone 800 `#292524` as surface, Stone 700 `#44403C` as raised). Reduce accent saturation ~10%. Semantic colors get darker container backgrounds.

## Spacing
- **Base unit:** 4px
- **Density:** Comfortable
- **Scale:**
  - 2xs: 2px
  - xs: 4px
  - sm: 8px
  - md: 16px
  - lg: 24px
  - xl: 32px
  - 2xl: 48px
  - 3xl: 64px

## Layout
- **Approach:** Grid-disciplined — sidebar + editor canvas, already established
- **Grid:** Single breakpoint shift: desktop = editor + resizable sidebar; mobile (≤900px) = stacked
- **Max content width:** No hard max (editor fills available space)
- **Editor surface:** On desktop, present the editor as a white document surface with a Stone 200 border and large radius against the warm Stone 50 workspace. On mobile, keep the editor edge-to-edge without a card border or radius.
- **Toolbar surface:** On desktop, use the Stone 50 page background with a Stone 200 outline and medium radius so the toolbar reads as a light control surface. On mobile, retain the white fixed bottom toolbar with only its top divider.
- **Border radius:**
  - sm: 4px — toolbar buttons, small controls
  - md: 8px — inputs, dropdowns, cards
  - lg: 12px — dialogs, large cards
  - full: 9999px — badges, pills, theme toggle

## Motion
- **Approach:** Minimal-functional — only transitions that aid comprehension
- **Easing:** `cubic-bezier(0.16, 1, 0.3, 1)` (ease-out for enters/interactions)
- **Duration:**
  - Micro: 80ms — button press feedback
  - Short: 150ms — hover states, toolbar button toggles
  - Medium: 300ms — sidebar expand/collapse, theme toggle, mobile toolbar expand
- **No entrance animations.** No scroll-driven effects. No decorative motion.

## Logo
- **Type:** Simple geometric icon — teal rounded square with upward trend line + arrow
- **Meaning:** Forward progress, tracking, growth
- **Usage:** Header (28px), favicon (24px SVG), mobile back-nav context
- **Implementation:** Inline SVG, no external file needed. Teal background (`#0D9488`) with white stroke paths.
- **SVG markup:**
  ```svg
  <svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect width="48" height="48" rx="10" fill="#0D9488"/>
    <path d="M12 28L20 20L26 26L36 16" stroke="white" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M30 16H36V22" stroke="white" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>
  ```

## Toolbar
The tool lists live in `src/components/editor/toolbar/toolRegistry.js`.

- **Desktop:** One row of related groups with a thin line between them. Anything that only appears sometimes, like cell shading, goes last so the other buttons never move.
- **Phone:** A fixed bottom row of seven tools plus an up arrow: bold, strikethrough, highlight, bullets, outdent, indent, undo. The arrow opens a tray above the row. Both use the same eight equal columns, so the buttons line up and are at least 44px tall.
- Opening the tray doesn't animate, and the toolbar stays on screen while pages switch.

## Popups
All popups use the shared pieces in `src/components/ui/`. Don't use the browser's `alert`, `confirm` or `prompt`.

- **Popover:** menus and pickers, placed next to the button that opened them. 8px radius. Menus are one flat list with thin lines between groups, never a menu that opens from a menu.
- **Dialog:** anything that needs an answer, centered. 12px radius. The title asks the question and the button says what it does ("Delete page", not "OK"). Destructive buttons are red.
- **Notice:** a short message over the header, where it hides neither the save status nor the toolbar. Something to read stays 8 seconds and can be dismissed, a confirmation like "Link copied" stays 2.5 seconds, and progress like "Writing AI Daily…" stays until it's finished. Show one with `src/stores/noticeStore.js`.
- Back on the phone and Escape on the laptop close the popup on top. Going to another page closes it too.

## Save status
The line under the title says one of these. The wording lives in `src/utils/saveStatus.js`.

- **Muted:** "Saved", "Saving…", "Checking for changes…"
- **Warning color:** "Only saved on this device", "Not saved yet, still trying", "Changed on another device"

## Sidebar
- The two buttons at the bottom name where the new item will go ("+ New page in Work").
- Dragging moves an item among its siblings only, and saves once, when you let go. Escape puts it back.
- On a phone, rows and the two bottom buttons are at least 44px tall, and the drawer opens with the current page in view.

## CSS Custom Properties
```css
:root {
  /* Accent */
  --accent: #0D9488;
  --accent-light: #14B8A6;
  --accent-dark: #0F766E;
  --accent-subtle: #CCFBF1;
  --accent-bg: #F0FDFA;

  /* Neutrals */
  --bg: #FAFAF9;
  --surface: #FFFFFF;
  --surface-raised: #F5F5F4;
  --border: #E7E5E4;
  --border-strong: #D6D3D1;
  --table-border: #78716C;
  --text: #1C1917;
  --text-secondary: #57534E;
  --text-muted: #A8A29E;

  /* Semantic */
  --success: #16A34A;
  --warning: #D97706;
  --error: #DC2626;
  --info: #0284C7;

  /* Fonts */
  --font-display: 'Satoshi', sans-serif;
  --font-body: 'Instrument Sans', sans-serif;
  --font-mono: 'JetBrains Mono', monospace;

  /* Spacing */
  --space-2xs: 2px;
  --space-xs: 4px;
  --space-sm: 8px;
  --space-md: 16px;
  --space-lg: 24px;
  --space-xl: 32px;
  --space-2xl: 48px;
  --space-3xl: 64px;

  /* Radius */
  --radius-sm: 4px;
  --radius-md: 8px;
  --radius-lg: 12px;
  --radius-full: 9999px;

  /* Floating things only */
  --shadow-float: 0 4px 16px rgba(28, 25, 23, 0.14);

  /* Motion */
  --duration-micro: 80ms;
  --duration-short: 150ms;
  --duration-medium: 300ms;
  --ease-out: cubic-bezier(0.16, 1, 0.3, 1);
}
```

## Decisions Log
| Date | Decision | Rationale |
|------|----------|-----------|
| 2026-03-24 | Initial design system created | Created by /design-consultation based on product context and Supabase data analysis |
| 2026-03-24 | Warm stone neutrals over cool slates | Personal tool should feel warm, not corporate. Easier on eyes for long editing. |
| 2026-03-24 | Teal accent (#0D9488) over blue | Every productivity app uses blue. Teal is distinctive without being loud. |
| 2026-03-24 | Satoshi + Instrument Sans + JetBrains Mono | Satoshi: geometric personality for headings. Instrument Sans: warm, readable body. JetBrains Mono: best-in-class for data. |
| 2026-03-24 | Collapsible mobile toolbar | Issue #35 — single row with 6 core actions + expand. Reclaims ~40px vertical space. |
| 2026-03-24 | Simple trend-line logo icon | Issue #34 — replaces Vite logo. Teal rounded square with upward trend arrow. Works at favicon size. |
| 2026-09-07 | White desktop editor surface | Give long-form content a crisp document canvas while preserving warm Stone 50 around it; keep mobile edge-to-edge. |
| 2026-09-07 | Lighter outlined desktop toolbar | Separate controls from content without a heavy gray slab; preserve the white mobile bottom toolbar. |
| 2026-09-13 | Docked toolbar changes paint only, never layout | Swapping the gutter onto the toolbar when pinned changed its content width, flipping it between one and two rows. The height change fed back into scroll position and flickered the toolbar ~120x/sec. Identical geometry in both states makes the loop impossible. |
| 2026-09-13 | Tighter desktop toolbar spacing (group padding 1px, gaps 3px) | Reclaims ~27px so the full control set stays on one row at desktop width even with the table-only cell-shading buttons present. Mobile keeps its roomier spacing. |
| 2027-01-01 | Phone toolbar: eight equal columns, with the extra tools in a tray above | The expanded toolbar wrapped into uneven rows. One grid keeps every button lined up and easy to tap. |
| 2027-01-01 | One set of popups (Popover, Dialog, Notice) | Menus and pop-ups each had their own look, and some were the browser's own. Shared pieces look and close the same way everywhere. |
| 2027-01-01 | Table actions listed directly in the right-click menu | They used to open to the side and closed before the mouse got there. |
| 2027-01-01 | Heading 1 in a page is smaller than the page title | They were the same size, so a page looked like it had two titles. |
| 2027-01-01 | Desktop toolbar groups separated by thin lines | Easier to scan, and nothing shifts when table tools appear. |
