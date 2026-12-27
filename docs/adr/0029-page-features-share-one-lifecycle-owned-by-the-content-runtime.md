---
status: accepted
---

# Page Features share one lifecycle, driven by the content runtime

The content runtime wired every Page Feature by hand: when to install it, which Trade Page Role and Preferences allow it, how it hears about Preference changes, what happens when it fails, and how it is released. Adding one feature meant editing about seven places in `runtime.ts` plus the test harness, and the features had drifted apart: some subscribed to Preferences themselves, some were hidden instead of removed when turned off, and some had no failure isolation at all.

## Decision

1. **One seam.** A standalone Page Feature states its identity, whether it is active for a given Trade Page Role and Preferences, how to install itself, and optionally how to apply changed Preferences. The runtime does the rest.
2. **Only standalone features use it**: Filter Shortcut, Result Board, Similar Item Search, the two-column layout and its hint, the page title, sale history capture, input helpers and the scroll anchor guard. Infrastructure (interceptor, event buffer, page role, load gate, Sidebar, console session, anchor monitor) stays explicit in the runtime, because its order is what the runtime exists to know. The result enhancement pipeline and the search form enhancements also stay outside: they hold Page Features of their own and other features depend on them.
3. **One install point**, after the page role is known and before the Sidebar mounts. A feature must register its event listeners synchronously while installing, because buffered early events are dropped once the Sidebar has mounted.
4. **Off means not installed.** When a feature stops being active it is released, and it is installed again when it becomes active. A feature without a single switch is always active. Similar Item Search is one of these: its Preference only controls the button on result rows, while Pinned Items keep their own entry to it.
5. **The runtime pushes Preference changes.** Features may read and update Preferences but do not subscribe. The Display Locale is applied first, then every feature is told synchronously, without waiting for the affix lexicon or the result pipeline.
6. **One failure releases the feature.** If installing or applying Preferences throws, the feature is released and stays Paused until the page is reloaded. Every Page Feature is isolated; one may be marked as not shown in Feature Status.
7. **Dependencies are given when a feature is constructed**, in one composition module. The runtime sees only the seam, and features do not depend on each other.

## Considered Options

- **Put infrastructure behind the same seam**: rejected. It would hide the ordering rules behind something that looks order-independent.
- **Let each feature subscribe to Preferences**: rejected, although it gives the smallest interface. Every feature would have to repeat locale ordering and failure isolation.
- **An early and a late install phase**: rejected. Early events are buffered and past history requests can still be read, so installing late loses no data. The cost is that hotkeys and the number wheel guard start only once the page role is known, and a history relay request arriving before that gets no answer.
- **Release only after three consecutive failures, as result rows do**: rejected. Row work repeats constantly and can fail while the official page redraws; installing happens once and Preference changes are rare, so waiting would leave a half-working feature on the page.
- **Pass one shared bag of page resources to every feature**: rejected. It would grow back into the wide dependency list this replaces.
