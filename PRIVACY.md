# Privacy Policy / 隱私權政策

Effective date / 生效日期：2026-12-07

- [English](#english)
- [繁體中文](#繁體中文)

---

## English

PoeXD Extension ("the extension") is an open-source helper for the official Path of Exile trade
site. The developer does not operate any server, and the extension contains no analytics,
advertising or tracking code.

### Data stored on your device

The extension stores the following data locally in your browser (`chrome.storage` /
`browser.storage`). It never leaves your device unless described below:

- Bookmarks, folders and stat group templates you create
- Search history records and live search connections to restore
- Trade results you pin: a copy of the item, its price, the seller's account name and whisper
  text, the listing time and the search it came from. Hideout travel and whisper tokens are never
  stored.
- Preferences such as theme, display language and layout
- Cached currency exchange rates
- Downloaded game data updates (item names, mods and tiers)

Uninstalling the extension deletes all of this data.

### Network requests

| Destination                                                                                                                                                           | When                                                                                                                                                                  | What is sent                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Official trade sites (`pathofexile.com`, `pathofexile.tw`, `poe.game.qq.com`) and their CDNs (`web.poecdn.com`, `webtw.poecdn.com`, `poecdn.game.qq.com`)             | While you use the trade site (and in the background when Market Translation is enabled, or when price conversion / Similar Item Search fetches Taiwan currency rates) | The same trade queries and live search connections the official site makes on your behalf; only when you start Similar Item Search, the search and fetch requests built from the chosen item's modifiers and properties are sent to the same site with your own logged-in session (no new host permission); when Market Translation is enabled, public official trade data and UI dictionary files (`translate.zh_TW.js` / `translate.zh_CN.js`) are fetched and cached locally; on the Taiwan realm, public hourly Currency Exchange snapshots from `webtw.poecdn.com` are fetched without cookies to compute exchange rates |
| `poe.ninja`                                                                                                                                                           | When price conversion is enabled or when you start Similar Item Search on the International realm                                                                     | The league name, to fetch public currency exchange rates                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| PoB share sites (`poe.ninja`, and `pobb.in` / `pastebin.com` only after you grant the optional permission)                                                            | When you paste a share link into the PoB shopping list                                                                                                                | A request for the raw PoB code of the link you pasted, without cookies; nothing else is sent, and the code is stored only on your device                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `yehshune.github.io/poexd-art` (static PoE 2 item images hosted by the developer on GitHub Pages)                                                                     | When the PoB shopping list shows PoE 2 item art                                                                                                                       | A plain image request for the item picture, sent without a Referer; nothing about your build or account is sent                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `poexd-data.poexd.workers.dev` (Cloudflare Workers), falling back to `yehshune.github.io/poexd-data-dist` (GitHub Pages): static game data published by the developer | When game data updates are enabled (on by default): when a trade page opens, at most once every 6 hours per game, or when you click "Check now"                       | Requests for a public data index and data files, sent without cookies; nothing about your searches or account is sent. As with any website, the host (Cloudflare or GitHub) sees your IP address. Turn off "Game data updates" in Settings to stop these requests; downloaded data is deleted within a day                                                                                                                                                                                                                                                                                                                    |

### Data sharing

The developer does not collect, sell or share any personal data.

### Changes and contact

Changes to this policy are tracked in this file's Git history. Questions can be filed as a
[GitHub issue](https://github.com/yehshune/PoeXD-Extension/issues). For security issues, see
[SECURITY.md](./SECURITY.md).

---

## 繁體中文

PoeXD Extension（以下稱「本擴充功能」）是《流亡黯道》官方交易網站的開源輔助工具。開發者沒有經營任何伺服器，
本擴充功能也不含任何分析、廣告或追蹤程式碼。

### 儲存在你裝置上的資料

本擴充功能只把以下資料存放在瀏覽器的本機儲存空間（`chrome.storage` / `browser.storage`），
除下文說明的情況外，不會離開你的裝置：

- 你建立的書籤、資料夾與常用詞綴群組
- 搜尋紀錄與可還原的即時搜尋連線
- 你釘選的交易結果：物品內容、價格、賣家帳號名稱與密語文字、刊登時間及來源搜尋；
  前往藏身處與密語所需的 token 一律不保存
- 主題、顯示語言、版面等偏好設定
- 快取的通貨匯率
- 下載的遊戲資料更新（物品名稱、詞綴與階級）

移除本擴充功能時，上述資料會一併刪除。

### 網路請求

| 對象                                                                                                                                                | 時機                                                                                                | 傳送內容                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 官方交易網站（`pathofexile.com`、`pathofexile.tw`、`poe.game.qq.com`）與其 CDN（`web.poecdn.com`、`webtw.poecdn.com`、`poecdn.game.qq.com`）        | 你使用交易網站時（以及啟用市集漢化時於背景更新，或在台服進行價格換算／「找相似」時）                | 與官方網站代你送出的相同交易查詢與即時搜尋連線；只有在你開始「找相似」時，才會以你自己的登入狀態，向同一個網站送出依所選物品的詞綴與屬性組成的搜尋與取得物品請求（不需要新的網站權限）；啟用市集漢化時會抓取官方公開交易資料與介面字典檔（`translate.zh_TW.js` / `translate.zh_CN.js`）並快取於本機；在台服進行價格換算時會以不帶 cookie 的請求向 `webtw.poecdn.com` 取得公開的每小時通貨交易所成交彙總以計算匯率 |
| `poe.ninja`                                                                                                                                         | 在國際服啟用價格換算或開始「找相似」時                                                              | 聯盟名稱，用於取得公開的通貨匯率                                                                                                                                                                                                                                                                                                                                                                                  |
| PoB 分享網站（`poe.ninja`；`pobb.in`、`pastebin.com` 需你先允許選用權限）                                                                           | 你在 PoB 購物清單貼上分享網址時                                                                     | 以不帶 cookie 的請求取回你貼上的那個分享的 PoB 代碼，不傳送其他資料；代碼只存在你的裝置                                                                                                                                                                                                                                                                                                                           |
| `yehshune.github.io/poexd-art`（開發者放在 GitHub Pages 的 PoE 2 物品靜態圖片）                                                                     | PoB 購物清單顯示 PoE 2 物品圖片時                                                                   | 單純的圖片請求，不帶 Referer；不會傳送你的 build 或帳號資料                                                                                                                                                                                                                                                                                                                                                       |
| `poexd-data.poexd.workers.dev`（Cloudflare Workers），無法連線時改用 `yehshune.github.io/poexd-data-dist`（GitHub Pages）：開發者發布的靜態遊戲資料 | 啟用「遊戲資料更新」時（預設開啟）：開啟市集頁時，每個遊戲最多每 6 小時一次，或你按下「立即檢查」時 | 以不帶 cookie 的請求取得公開的資料索引與資料檔，不傳送你的搜尋或帳號資料；與瀏覽任何網站相同，主機（Cloudflare 或 GitHub）會看到你的 IP 位址。在設定中關閉「遊戲資料更新」即可停止這些請求，已下載的資料會在一天內刪除                                                                                                                                                                                            |

### 資料分享

開發者不會收集、販售或分享任何個人資料。

### 政策變更與聯絡方式

本政策的變更記錄於此檔案的 Git 歷史。如有疑問，請於 [GitHub Issues](https://github.com/yehshune/PoeXD-Extension/issues)
提出；安全性問題請參閱 [SECURITY.md](./SECURITY.md)。
