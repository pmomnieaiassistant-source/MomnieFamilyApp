# Momnie interface design — incremental refresh
Start with the mailing screen (17.17) as a pilot. The reference is the compact, calm dashboard-style chat prototypes: not a literal copy of ChatGPT, but a consistent native-feeling Momnie design.

## Principles
- Information first: clear title, short subtitle, strong numeric summaries and meaningful progress.
- One primary action per workflow step; secondary actions lighter; destructive actions separate.
- Use existing theme tokens; restrained neutral surfaces, green completed, blue in progress, red only when attention is required.
- Compact but readable: 12–16px padding, 12px spacing rhythm, 18px cards, 10–12px controls, 44px touch targets for primary controls.
- Group list rows, use separators instead of a box for each row.
- Preserve functionality, data, permissions and sync. No backend changes for visual-only refinement.
- Keep mobile and desktop in sync; lightweight HTML/CSS, no new dependencies. Honor reduced motion and keyboard focus.
- Scope new components first, then generalize proven patterns.

## Sequence
1. Mailings dashboard (pilot).
2. Today/home dashboard and tasks.
3. Planner and day navigation.
4. Homa chat and action summaries.
5. Family, contacts, lists, meals and remaining details.
6. Unify proven components and retire duplicative styling.

Review each screen, retain existing actions, test narrow phone widths and desktop, obtain feedback before generalizing. No feature splash for visual-only refinement.

## Camp scheduler (17.31)
Dashboard for actual school breaks, attention filters, a side-by-side child grid, daily coverage sheets, open dated reminders and a searchable camp directory. Tentative bookings are visually distinguished; price totals are estimates, not payment balances. Preserve existing booking data and controls.

## Task editor (17.37)
First editor pilot: title first; type, assignment, due date and repeat grouped; type-specific fields remain visible; notes, house, files and notification controls in expandable More options; Homa fill stays available. Reuses native field and save handlers and preserves blank due-date semantics.
