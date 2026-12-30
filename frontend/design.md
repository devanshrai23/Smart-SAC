# Design: Smart SAC

The rules every page of the web app shares. Read this before you add or restyle a screen, and change it on purpose. The tokens are in `src/index.css`, and `tailwind.config.ts` names them.

## The idea

The app looks like the place: an indoor court seen from above. The header is the court, a yellow line closes it, and the page is the floor. Equipment hangs on a rack as numbered tags.

## Colours, and what each one means

| Token | Use it for |
| --- | --- |
| `court` (green) | The page header, "out", "booked", the desk's own words |
| `court-deep` | The bar outside the lines: navigation, and wells on the header |
| `line` (yellow) | Yours, held for you, waiting, the current choice on the header |
| `primary` | The main button, links, the current choice on the floor |
| `destructive` (clay) | Broken, overdue, blocked, and actions that can't be undone |
| `card` (chalk) | Things that lie on the floor: tags, forms, dialogs, "free" |
| `background`, `muted` | The floor, and quiet areas on it |

- Use the tokens only. No other colours, no Tailwind `white` or `black`.
- Colour never stands alone. A state always has its word too.
- Dark mode uses the same names. The court stays green in both.

## Type

- **Big Shoulders Display** for the wordmark, headings and large numbers: `.type-display`, `.type-title`, `.type-heading`.
- **Archivo** for everything else: buttons, labels, tables, names, text.
- Sentence case everywhere, no spaced capitals. Item names are stored in lower case: `.sentence` raises the first letter.
- Numbers that change or line up get `.tabular`.
- Both fonts are in the app. Never load one from another site.

## Layout

- Every page is `Navbar`, then `PageHeader`, then `<main className="shell …">`. `.shell` is the only page width.
- The page's main action and its filters go in `PageHeader`, not on the floor.
- A long page is made of `.part` sections: the name on the left, the content on the right, a rule between them.
- No cards inside cards. A list is rows with rules. A card is only for one thing you act on.
- A grid that has columns on wide screens starts with `grid-cols-1`, so a long word can't push a phone page sideways.

## Parts to reuse

| Part | For |
| --- | --- |
| `Segmented` | A short list of choices. `tone="band"` on the header, `floor` on the page |
| `SearchInput` | Every search box |
| `StatusTag` | Every status word |
| `EquipmentRack` | The student's view of the equipment |
| `DeskRow`, `HoldQueue` | Something that waits on the desk: the time large, then the item, the student and the action |
| `TicketRow`, `TicketTimeline` | Tickets, for students and staff |
| `GoogleButton` | Google sign-in. Google sets its words and the colours of its logo |
| `EmptyState`, `ErrorState`, `ListSkeleton` | Nothing yet, a failed load, loading |
| `.text-link`, `.hit` | Links in text, and a finger-sized area around small controls |

One filled button per area. The others are `outline` or `ghost`. On the header use `line` and `band`.

## States

Each list needs four: loading, empty, failed and full. After a failed load, never say that a list is empty. A skeleton has the size of what replaces it.

## Motion

Quiet. Only `transform`, `opacity` and colours move, for 150 to 200 ms. Focus rings appear at once. With reduced motion, nothing moves.
