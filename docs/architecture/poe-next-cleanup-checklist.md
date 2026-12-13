# `poe-next` 全面升級後可移除之舊版相容清單

國際服（`www.pathofexile.com`）的 PoE 1 與 PoE 2 市集已於 2026-12-07 遷移至 `poe-next` 單一 Vue 3 應用；台服（`pathofexile.tw`）PoE 1 市集於 2026-12-09 實機確認同樣已是 `poe-next`（`#trade > .results`、`provides.static_`、Vue Router 4，不再載入 require.js）。目前保留下列舊版相容路徑，主要是為了支援尚未完成升級的區域服：國服（`poe.game.qq.com`，2026-12-09 確認只換了 `poe-next` 外殼，仍有 `#vue3-portal`、require.js、`translate.zh_CN.js`，且沒有 `provides.static_` 與 router）、韓服 `poe.kakaogames.com`、日服等（韓服、日服尚未確認）。

**新版頁框不屬於清理範圍**：PoE 2 專屬網域 `pathofexile2.com`（2026-12-13 起 `www.pathofexile.com/trade2` 也轉到這裡）使用另一種頁框：`body > #app > .account-bar, nav.poe2-nav, main.trade__main, footer.footer`，Vue app 掛在 `#app`，沒有 `.wrapper`／`.content`／`#trade`。擴充以 `utils/trade-page-dom.ts` 同時支援兩種頁框，下表中與 `#app` 有關的項目**不可**照字面移除：`#app` 在新版頁框是 Vue app 與整頁容器。

**移除前置條件**：確認所有支援的區域服（PoE 1 與 PoE 2）皆已切換為 `poe-next`（皆使用單一 Vue 3 app（`#trade` 或新版頁框的 `#app`）、`.results`、`provides.static_`、`window.localeContext`、`onGlobalKeydown` `blur()→focus()`）。

程式碼內對應位置皆標註 `TODO(poe-next-cleanup):`，可用 `git grep "TODO(poe-next-cleanup)"` 一次盤點。

---

## 一、功能性 Workaround

| 項目                      | 檔案                                                                                                                            | 舊版原因                                                   | `poe-next` 現況                                                          | 清理方式                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| Enter 送出前強制 `change` | `entrypoints/content/logic/search-enter-commit.ts`、`entrypoints/content/logic/runtime.ts`、`tests/search-enter-commit.test.ts` | 舊官網在 `keydown(Enter)` 直接搜尋，晚於 `change` 寫入數值 | `poe-next` 的 `onGlobalKeydown` 已自行做 `blur() → focus() → doSearch()` | 刪除模組、移除 `runtime.ts` 註冊與對應測試，並從 `e2e/official-page-contract.ts` 移除引用 |

---

## 二、DOM 結構舊版相容（`#vue3-portal`、`#app`、舊 Toast 容器）

| 項目                                   | 檔案                                                                   | 清理內容                                                                                                                              |
| -------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| 雙欄版面 `#vue3-portal` CSS            | `entrypoints/content/logic/two-column-layout-styles.ts`                | 移除 `:not(#vue3-portal)` 與 `#trade > #vue3-portal` 規則（保留動態標記包裝層 `data-poexd-results-host` 防禦未來改版）                |
| 雙欄版面 `#vue3-portal` 測試           | `tests/two-column-layout.test.ts`                                      | 將模擬 DOM 改以直接 `#trade > .results` 為主，移除 `#vue3-portal` 專用案例                                                            |
| 線上搜尋主控台防呆                     | `entrypoints/content/logic/live-search-console-host-guard.ts`          | 從 `PRESERVED_CONSOLE_RESULT_SELECTORS` 移除 `#vue3-portal`、（`REQUIRED_CONSOLE_ANCESTOR_SELECTORS` 的 `#app` 是新版頁框容器，保留） |
| 官方 Toast 監聽                        | `utils/trade-toast-translation.ts`                                     | 移除 `#vue3-portal` 與舊版 `#trade.firstElementChild` 匿名包裝監聽（僅保留 `document.body`、`#trade` 與 `body` 下匿名 `<div>`）       |
| 官方導覽列 `.navigation` / `.nav-tabs` | `utils/trade-navigation-selectors.ts`、`e2e/official-page-contract.ts` | 移除 `.navigation` 與 `.nav-tabs` 舊版回退，只保留 `poe-next` 的 `.trade__navigation` 與 `ul.main` / `ul.account`                     |
| 過場頁分類器                           | `utils/trade-interstitial-classifier.ts`                               | 檢視是否還需 `#app` / `.layout` 判斷                                                                                                  |

---

## 三、Vue 實例與 Store 舊版回退

| 項目                       | 檔案                                                                                         | 清理內容                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vue 2 `__vue__` 與舊選擇器 | `entrypoints/main-world/poe-runtime-reader.ts`                                               | 1. `getVueStore()` 只讀 `#trade` 或新版頁框 `#app` 的 `__vue_app__.config.globalProperties.$store`（移除 `.layout`、`body`、`.search-advanced-items` 與 `__vue__` BFS）<br>2. `getTradeRootComponent()` 移除 `el.__vue__` Vue 2 回退<br>3. `findTradeStaticData()` 移除 `_data.static_`、`$children` 與舊版第 0 層 `proxy.static_` 回退（只留 `provides.static_`）<br>4. `resolveTradeRootLoaded()` 可簡化為僅支援 Deferred `{ state }`（若確認全服皆改為 Deferred） |
| 金絲雀與 E2E 探針          | `e2e/official-page-contract.ts`、`e2e/live/page-probes.ts`、`e2e/stat-group-template.e2e.ts` | 移除 `__vue__`、`.layout` 與 `proxy.static_` 回退（`#app` 是新版頁框的 Vue app，保留）                                                                                                                                                                                                                                                                                                                                                                               |

---

## 四、市集漢化與資料來源舊版回退

| 項目                                        | 檔案                                                                                                                                       | 清理內容                                                                                                                                                                             |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `window.__` 與 `proxy.static_`              | `utils/market-translation-page.ts`、`utils/market-translation-runtime.ts`、`utils/market-live-cache.ts`                                    | 移除 `window.__` 寫入與 `proxy.static_` 回退；並驗證 `localizeResultsAppDom` 在所有版面與錯誤列皆已由 `localeContext` 覆蓋後再決定是否移除                                           |
| `translate.zh_TW.js` / `translate.zh_CN.js` | `utils/market-translation-live.ts`、`utils/market-translation/live-parsers.ts`、以及 `poexd-data` 的 `src/trade/market-translation-api.ts` | **特別注意**：需先確認台服（`webtw.poecdn.com`）與國服（`poecdn.game.qq.com`）改用 `/dist/zh_*.json` 且下架 `/js/translate.zh_*.js` 後，再將 `poexd-data` 與擴充即時刷新來源一併切換 |
