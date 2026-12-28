---
status: accepted
---

# A Full Backup may carry Sale Records

ADR-0025 decided that Market Analytics gets its own backup file "rather than bloating the existing lightweight settings backup". That settings backup held Preferences only, so users moving to another computer had to know about three separate exports, and had no way at all to move history, Pinned Items or PoB builds. The **Full Backup** replaces it with one file for all of the user's data.

## Decision

1. **Sale Records are a category of the Full Backup**, selected by default like the others. This amends decision 2 of ADR-0025: the ledger still lives in its own IndexedDB database, but its backup is no longer only a separate file.
2. **The standalone Market Analytics backup stays**, because it can cover a single league or account. The Full Backup does not import standalone files; it tells the user where to import them.
3. **The user chooses categories on export and on import.** Someone who only wants a small settings file unchecks the rest, which answers the size concern of ADR-0025.
4. **Import merges, except for settings.** Preferences are replaced by the file; every other category keeps local data and adds what is missing, within the existing limits. Once writing starts, each category succeeds or fails on its own; a file with a broken structure is refused before anything is written.
5. **Reading the ledger goes through the background in batches**, because a whole ledger can exceed the size limit of one extension message.

## Considered Options

- **Leave Sale Records out and link to the Market Analytics export**: rejected. "Back up everything" that omits the largest and least recoverable data would mislead people; official Trade history only keeps a short window.
- **Export automatically before every import**: rejected for now. Import never deletes local data except settings, which the preview states.
- **Encrypt the file**: rejected. A forgotten password would lose the data. The section says next to the export button what the file may contain.

## Consequences

- A backup file can contain the user's account name, seller names, whisper text and sale history, so it is no longer harmless to share. PRIVACY.md and the export section say so.
- The whole file is built and parsed in memory in the page, so a very large ledger makes export and import slower.
