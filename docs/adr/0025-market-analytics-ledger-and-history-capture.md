---
status: accepted
---

# Market Analytics stores full local ledgers in IndexedDB and captures Trade history via quota-guarded same-origin polling

The official Path of Exile asynchronous Trade history page (`/trade/history` and `/trade2/history`) retains only a bounded rolling window (older entries disappear or degrade into unknown items) and offers no aggregation, currency conversion, mod breakdown, or export. Players want a personal **Market Analytics (市集統計)** workspace that archives their own **Sale Records (售出紀錄)** permanently on device, preserves PoeXD's zero-backend privacy model, and hosts a second independent module for scheduled **Price Watches** (ADR-0026) under the same standalone full-page shell.

Verified on 2026-12-10 through `pnpm poe` against `https://www.pathofexile.com/trade/history` and live probes of the official Currency Exchange CDN:

- **Undocumented strict 3-hour rate limit:** `GET /api/trade/history/<league>` enforces `x-rate-limit-policy: trade-history-request-limit` per account with `x-rate-limit-account: 5:60:60,10:600:120,15:10800:3600` (15 requests per 3 hours; exceeding it imposes a 1-hour penalty) and shares that quota with the user's own browsing of the history page.
- **Payload shape:** Each entry holds `{ time, item_id, item, price }` (sales only, ~95–100 recent entries per response). `item_id` is a stable 64-character hex identifier suitable for deduplication; `item` is the full official item JSON **without** `item.extended`; neither buyer account nor original listing time is present. The logged-in account (`name#discriminator`) is readable from the page profile link.
- **Historical Currency Exchange CDN:** Both `webtw.poecdn.com/api/currency-exchange/{,poe2/}{hourTimestamp}` (already in `host_permissions`, ADR-0023) and `web.poecdn.com/api/currency-exchange/{,poe2/}{hourTimestamp}` (no CORS header, not yet in `host_permissions`) return `200 OK` for completed UTC-hour snapshots at least 45 days back, using the exact schema consumed by `solveTwCurrencyRates`.

## Decision

1. **Standalone full-page workspace with lightweight entry points.** Market Analytics opens as its own extension page so wide charts, heatmaps, and tables work without cramping the Sidebar and remain readable offline or during site maintenance. Entry points live in the Sidebar, Popup, and an inline status strip on `/trade/history` and `/trade2/history`. Implementation ships in two phases: Sale Records first, then Price Watches (ADR-0026).
2. **Dedicated IndexedDB with full item snapshots and separate backup.** All Sale Records, Price Watches, Price Samples, and cached historical currency buckets live in a dedicated `IndexedDB` database rather than `chrome.storage.local`. Each Sale Record retains the full official `item` JSON (with no automatic pruning; users manage space via per-league deletion) so bilingual item cards and normalized-mod analytics can be recomputed locally without `item.extended`. The analytics page deliberately offers no PoB export or Similar Item Search: it reviews past sales, it is not a place to start new searches. Backup/restore uses a dedicated Market Analytics JSON file rather than bloating the existing lightweight settings backup; CSV export covers filtered sales tables.
3. **Four-dimensional ledger partitioning with safe fallback.** Sale Records are partitioned by `(gameVersion, realm, league, account)` and deduplicated by `item_id` within each partition. If the logged-in account cannot be parsed from page DOM (e.g., after a realm markup change), records are stored in an explicit unidentified-account bucket with a merge path rather than silently dropped.
4. **Passive capture plus quota-guarded same-origin polling.** Visiting `/trade/history` or `/trade2/history` passively captures responses via `network-observer`. While any logged-in Trade tab is open, a single Background coordinator also polls the tab's active league every 30 minutes by default (toggleable and configurable, relayed through the open same-origin Trade tab to avoid Cloudflare challenges, never duplicated across tabs). Every response inspects `x-rate-limit-account-state`: if 3-hour remaining quota is `<= 5` or HTTP 429 occurs, automatic polling backs off immediately to preserve headroom for manual browsing and explicit "Sync Now" clicks.
5. **Historical valuation with zero store-update permission prompt.** Taiwan leagues automatically backfill UTC-daily Currency Exchange CDN snapshots via existing `webtw.poecdn.com` permissions and cache them in `IndexedDB`. International leagues lock live `poe.ninja` rates for near-real-time captures (within 24 hours of sale); older backfilled records stay marked as unbackfilled unless the user opts in to `https://web.poecdn.com/*` via `optional_host_permissions`, after which International also backfills UTC-daily CDN snapshots. The UI toggles between sale-time valuation and current live rates; realms or currencies without rates show per-currency totals like Result Board.
6. **Normalized mod-template analytics (no guessed hybrid tiers).** Because `/api/trade/history` omits `item.extended`, Phase 1 affix analytics parses raw item mod text through PoeXD's existing game-data mod parsers into normalized stat templates rather than attempting lossy hybrid tier decomposition.
7. **Explicit non-goals for this phase.** Live unsold stash inventory tracking (deferred until official OAuth stash access exists), `Client.txt` whisper log import, and user-cloud sync are out of scope; Sale Records reserve an optional local metadata slot for future manual crafting-batch/cost tagging.

## Considered Options

- **Passive capture only (no background polling):** Zero extra requests, but most players rarely open `/trade/history` and would suffer silent gaps once sales roll past the ~100-item window.
- **Short-interval polling (e.g. every 5 minutes) or direct Background `fetch`:** Rapidly exhausts the `15 / 3 hours` account cap (triggering a 1-hour lockout) and hits Cloudflare challenges from Background contexts.
- **Add `https://web.poecdn.com/*` directly to `host_permissions`:** Simpler code path for International historical backfill, but triggers an extension permission-change warning on store update for existing users. Putting it in `optional_host_permissions` keeps updates silent while still unlocking exact historical rates on demand.
- **Store compact summary fields instead of full `item` JSON:** Smaller storage footprint, but forfeits full item cards and future mod re-indexing.

## Consequences

- Multi-league sessions only auto-poll the league currently open in a Trade tab; other leagues sync when visited or manually triggered.
- Adding `https://web.poecdn.com/*` as an optional permission requires a small opt-in flow inside Market Analytics (mirroring `pobb.in` / `pastebin.com` optional permissions).
- Normalized mod analytics reflects mod presence and sale value accurately across realms, while intentionally omitting per-tier breakdowns until official history payloads expose `item.extended`.
