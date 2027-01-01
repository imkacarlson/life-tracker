# TODOS

## Navigation / Architecture

**Route-native navigation**
**Priority:** P2
Replace hash → `resolveNavHierarchy` (async Supabase lookup) with page identity stored in route state. Eliminates the Supabase call from the critical navigation path entirely; improves cold-start reliability on slow networks.
*Deferred from: (feature/design-system-overhaul)*

## Cache / Data

**Navigation cache invalidation on page section move**
**Priority:** P3
If a page-move-to-section feature is ever added, `pageHierarchyCache` entries will become stale. Add cache busting by `sectionId` or invalidate the affected entry on page update.
*Deferred from: (feature/design-system-overhaul)*

## Mobile UX

**Haptic feedback on mobile toolbar buttons**
**Priority:** P3
Add `navigator.vibrate(10)` (or equivalent) on toolbar button tap for native-feeling response. Out of blast radius for issue #124 keyboard fix.
*Deferred from: (issue/124-keyboard-toolbar), CEO phase*

**Mobile role definition: full authoring vs capture/triage**
**Priority:** P2
Strategic question: should mobile be a full authoring environment (current direction) or a lightweight capture/triage tool? Codex flagged this during #124 planning as relevant to long-term UX direction. Worth a dedicated office-hours session before any large mobile-specific feature work.
*Deferred from: (issue/124-keyboard-toolbar), CEO phase*

## Completed

**Conflict modal accessibility**
**Completed:** 2027-01-01
It is now a native dialog, which moves focus in and keeps it there. Escape does nothing on purpose: one of the two versions has to be picked.

**Spurious conflict from two-effect draft detection split**
**Completed:** v0.1.2.0 (2026-03-28)
Merged both effects into a single atomic effect and added content equality check. Also auto-clears stale same-content drafts from localStorage.
