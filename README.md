# ❓ OpenQ

**[繁體中文](README.md) | [English](README.en.md)**

**排隊中的討論區** — 活動用的即時問答。開一條 queue，分享連結，觀眾排隊提問，並以投票將最好的問題推到最前。無須註冊，無須安裝 app，毫無阻力。

線上示範：[openq.hectorchan.com](https://openq.hectorchan.com)

## 運作方式

文字資料以去中心化 graph 資料庫 [Gun.js](https://gun.eco) 儲存，分 3 層：

1. **公開首頁** — 內容不限，人人可見。
2. **一條 queue** — 輸入 queue 名稱並按綠色箭嘴（或前往 `/queue-name`），即可加入只有知道名稱者才找得到的 queue。
3. **私人頁面** — 以電郵登入（連結 + 6 位數字碼，見下文「登入」）並認領一個頁面名稱，即開啟屬於自己的私人頁面 `u/<name>`。按 `Esc` 離開 queue。

## URL 即狀態

凡可分享的東西，都在 URL 之內（`src/libs/url.js` 是唯一建立及解析 URL 的地方，`test/url.test.mjs` 固定其 contract）：

- `/<queue>` — 一條 queue；進出均為真正的 navigation，因此「返回」、重新整理及分享的連結都會去到正確的 room。與真實 route 或檔案同名者（`settings`、`auth`、`api`、`u`、`og.png` 等）屬保留名稱，輸入時會被拒絕。
- `/u/<name>` — 私人頁面（可 deep link，並非名為 `u/<name>` 的 room）。
- `?sort=newest&filter=answered` — 可分享的檢視狀態（預設值會省略）；`?present=1` 為投影畫面。
- `#q-<postKey>` — 直達某條問題的 deep link：畫面會捲動至該問題並標示出來。每張問題卡均有 🔗 按鈕，可複製此連結。
- 任何地方均可經 🔑 按鈕登入（完整 header 保留內嵌面板）。以 magic link 登入後，會返回提出要求時所在的頁面；6 位數字碼輸入第 6 位後自動提交。

## 託管及部署 — Cloudflare Pages

Web app 託管於 **Cloudflare Pages**（project `openq`，https://openq.pages.dev），於 2026-11-29 由 Vercel 遷移過來。它是**靜態 export**（`next.config.js` 的 `output: 'export'` → `out/`）：app 完全在 client 端執行，因此沒有 server runtime。不明路徑會送出 `404.html`，即 app shell（`src/pages/404.js` re-export Home），從而保留 client 端的 room routing（`/<queue>`、`/u/<alias>`）；`functions/_middleware.js` 令這些路徑以 200 回應，缺失的檔案則仍為 404。原有唯一的 API route 改為 Pages Function，位於 `functions/api/verify-tip.js`，因此對 client 而言 `POST /api/verify-tip` 並無改變。登入 backend 仍為獨立的 `openq-auth` Worker + D1，位於 `worker/`（遷移時未有改動）。

Pages project 的 custom domain：`openq.hectorchan.com`、`openq.dawnstudio.app`，另有別名 `openforum.hectorchan.com`、`openmic.hectorchan.com` 及 `www.openq.hectorchan.com`。

部署：每次 push 至 `main`，`.github/workflows/deploy.yml` 即執行測試、build、`wrangler pages deploy`，然後作線上檢查，失敗則 rollback。只有 repo variable `PROD_DEPLOY` 為 `on`，並已設定 secret `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` 時才會部署；在此之前該 run 顯示紅色，production 不變。人手部署（direct upload；此 Pages project 並無連接 GitHub）：

```bash
npm ci
npm run test:verify-tip   # failing-if-broken tests for the Pages Function
npm run deploy:pages      # = npm run build && npx wrangler pages deploy out --project-name openq
```

2026-11-29 遷移時的部署，用的是等效的 Direct Upload API 路線（build 機器上沒有 wrangler 登入）：先 build，執行 `npm run dist:deploy` 準備 `deploy-dist/`（`out/` + 由 `scripts/build-deploy-dist.mjs` 從 `functions/api/verify-tip.js` 產生的 `_worker.js`），再經 Pages Direct Upload API 建立 deployment，並將 `_worker.js` 作為獨立的 multipart field 傳送（當作普通 asset 檔案傳送，並*不會*啟用它）。兩條路線產生相同的網站；無論採用哪條，API route 的正本均為 `functions/`。

Wrangler 需要對該帳戶有 Pages edit 權限的 Cloudflare API token（或 `wrangler login`）。部署後，清除 `hectorchan.com` 及 `dawnstudio.app` 兩個 zone 的快取，並在線上核對 custom domain（首頁、`/auth/magic`、一個 room 路徑，以及以假 key 呼叫 `POST /api/verify-tip` → `{"ok":false}`）。

## 登入 — Dawn 標準登入（只用於頁面擁有權）

Queue 在設計上是匿名的，並會維持如此：提問、投票、主持 queue 均無須登入。登入只為一件事而設：**擁有私人頁面名稱**。所用的是 Dawn app-auth 標準（`@dawn-studio/auth`），並非自製方案：

- 電郵 → **同一封電郵同時附上**登入按鈕（magic link）及 **6 位數字碼**；用了其中一個，另一個即告失效；兩者均只可使用一次，並於 **15 分鐘**後過期；數字碼**輸入錯誤 5 次**即作廢；登入電郵限制為**每個電郵地址每 10 分鐘 3 封**。
- 數字碼直接在 app 內輸入，因此在已安裝到主畫面的 web app 內亦可登入（電郵連結在瀏覽器開啟，無法觸及該 app 的 cookie jar）。連結會去到 `/auth/magic`，由 JS 以 POST 送出 token，因此郵件掃描器的 prefetch 不會用掉它。
- Backend：此 repo 的 `worker/`，是獨立的 Cloudflare Worker + D1（`openq-auth`），因為此 web app 託管於 Cloudflare Pages。Session 為 Bearer token，由 app 保存並以 `Authorization: Bearer …` 傳送（沒有 cross-origin cookie）。
- **坦白說，舊有的 Gun 密碼帳戶無法遷移：** 那些帳戶是 Gun keypair，沒有附帶電郵，因此無從對應。頁面名稱由已登入的用戶重新認領，先到先得。

## 活動問答功能

每個 thread 同時是一條即時問答 queue：

- **投票** — 每條問題均有大型 ▲ 按鈕及票數。按一下投票，再按一下收回。票數按帖文儲存於 `t/<thread>/v/<postKey>`，格式為 `{voterId: 1}`；匿名 voter id 存於 `localStorage`（`rg_vid`）。卡片重新排序時有動畫。
- **主持人控制** — 若 queue 未有主持人，首位訪客建立 queue 即成為主持人（`t/<thread>/meta` = `{hostId, createdAt, expiresAt, closed}`）。主持人 id 存於 `localStorage`（`rg_host_<thread>`）。主持人可將一個帖文置頂、刪除帖文（票數及狀態一併清除），以及關閉或重開 queue。所有主持人控制均由 client 端執行（見下文注意事項）。
- **標示為已回答** — 主持人按問題上的 ✓，即標示為已回答（存於 `t/<thread>/st/<postKey>`，格式為 `{answered, hidden, flags: {voterId: 1}}`）。已回答的問題有綠色 badge；篩選分頁可切換 🟢 Open / ✅ Answered / 📋 All。
- **Spotlight + 投影模式** — 主持人可將一條問題設為焦點（「🎙 now discussing」，存為 `meta.discussingKey`），該問題會在 queue 內以提詞機式橫幅顯示。在投影機或第二螢幕開啟 `/<queue>?present=1`，即為只顯示焦點問題的全螢幕即時畫面，並隨主持人轉換問題自動更新。
- **搜尋及排序** — 搜尋框即時篩選不斷湧入的問題；可按 🔥 最多票或 🕐 最新排序（置頂問題永遠在最前）。
- **重複提示** — 輸入期間，以 token 重疊的模糊比對提示「Similar question already asked」，令觀眾投票支持，而不是重複發問。
- **觀眾舉報** — 任何人均可舉報問題；滿 3 次即自動對非主持人隱藏。主持人仍可看見被舉報的帖文（變暗並顯示舉報次數），並可取消隱藏或刪除。由 client 端執行。
- **慢速模式** — 主持人可設定每個瀏覽器兩次發帖之間須相隔 15/30/60 秒（`meta.slowModeSec`，以 localStorage 執行）。由 client 端執行，UI 亦有註明。
- **主持人通知** — 可選開關：有新問題時發出瀏覽器通知及輕微提示聲（開啟時才要求權限，並記住選擇）。
- **即時統計** — queue header 顯示問題數目、總票數及大約參與人數（由投票的 voter id 及作者 id 去重得出）。
- **CSV 匯出** — 主持人可下載全部問題，附作者化名、票數、狀態（answered/open/hidden）、舉報次數及時間。
- **Queue 標題及簡介** — 主持人可編輯（`meta.title`、`meta.desc`），顯示於 queue 頂部。
- **匿名頭像** — 每個帖文均有由發問者匿名 id 固定推算的 emoji + 顏色 badge（附加存於 `t/<thread>/a/<postKey>`；舊帖文只顯示預設頭像）。
- **化名作者** — 每個作者 id 固定對應一個親切的化名，例如「Clever Fox-7Q2」（同一瀏覽器永遠得到同一名稱）。所有人都看見 emoji 頭像；**主持人會看見旁邊的化名**，其他人則可在 tooltip 看見。自己的問題有青色外圈 + 「you」badge，方便辨認；🙋 **Mine** chip 可將清單篩選至只顯示自己的問題。
- **主持人作者面板** — 列出 queue 內每位作者及其問題數目、所得總票數。按一行即可將問題清單篩選至該作者（可與 Open/Answered/All 分頁及搜尋並用）。每行有 **Mute** 按鈕：被靜音作者的問題對觀眾隱藏（主持人仍可看見，變暗顯示，並可解除靜音）。靜音紀錄存於 `t/<thread>/meta/mutedAuthors`，由 client 端執行。
- **主持人回覆（公開答案）** — 主持人可回覆任何問題；回覆以 thread 形式顯示於問題卡之下，所有人可見，並附 HOST badge。只有一層（不設巢狀回覆）。存於 `t/<thread>/r/<postKey>/<replyKey>`，只有主持人可寫入（由 client 端執行，信任模型與置頂／刪除相同）。
- **觀眾回覆（thread 討論）** — 不只主持人，任何人均可回覆問題：按 Reply 即可加入討論。回覆收於「💬 N replies」開關之下；主持人回覆保留 HOST badge，觀眾回覆顯示作者的化名頭像（自己的顯示「you」）。主持人可刪除任何回覆；作者可刪除自己的回覆。新回覆儲存為 `t/<thread>/r/<postKey>/<replyKey>` = `{text, by}`（只有主持人可回覆的年代所留下的純文字回覆，顯示為 HOST）。慢速模式同樣適用於回覆。由 client 端執行；回覆會直接發布，不經預先審核 queue。
- **📊 即時投票** — 主持人可在 queue header 發起單選投票（問題 + 2–6 個選項）。投票定義存於 `t/<thread>/polls/<pollId>` = `{q, options, by, createdAt, closed}`；選票存於 `t/<thread>/polls/<pollId>/votes/<voterId>` = 選項 index，每個瀏覽器一票，投票開放期間可更改。觀眾看見有動畫的結果橫條、票數及 %，以及「✓ you voted」狀態。主持人可關閉（凍結結果）、重開或刪除投票。投票顯示於問題清單之上的可摺疊區域，並包含於 CSV 匯出。由 client 端執行。
- **🗳️ 投票額度** — 每個瀏覽器在每條 queue 均有投票額度：預設 5，主持人可設為 1–10 或 Unlimited（`meta.voteBudget`；沒有此值即為 5）。投票用去一個，收回則退還一個。Header 顯示「🗳️ N votes left」；用盡後 ▲ 按鈕停用，並提示可收回一票。已用數目如實由 graph 推算，即 `t/<thread>/v/<postKey>` 中含有自己 voter id 的項目，而不是 localStorage 計數器。由 client 端執行。
- **Host key／共同主持** — 主持人 id 存於 `localStorage`（`rg_host_<thread>`），因此清除網站資料會令 queue 失去主持人。Queue header 的 **🔑 Host key** 面板顯示該 key 並附複製按鈕：可將其保存，在另一部裝置輸入以取回主持權（**🔑 Have a host key?** 認領框），或分享予他人以增加共同主持。任何持有此 key 的人均可管理 queue。注意：此 key 是*共用 secret*，並非密碼學驗證；任何可寫入 Gun graph 的 client 均可直接覆寫 `meta.hostId`（last-writer-wins），因此請視之如密碼。
- **預先審核模式** — 主持人開關（`meta.moderated`）。開啟後，觀眾的問題會進入待審 queue（`t/<thread>/p/<postKey>`），而不是公開清單；發問者看見「Sent for review 👀」toast，主持人則看見「⏳ Pending review (n)」queue，每項可按 Approve / Reject。批准會將文字複製至主 node（其後票數、舉報、已回答等均適用）；拒絕則將其捨棄。作者 id 仍會記錄於 `a/<postKey>`，主持人因此可知發問者是誰。由 client 端執行。
- **合併重複問題** — 主持人可將一條問題併入另一條（「🔀 Merge」→ 可搜尋的選擇器）。被合併的問題從清單消失，其票數加入目標問題顯示的總數（存於 `st/<sourceKey>`，格式為 `{mergedInto: <targetKey>}`）。目標卡會向主持人顯示「🔀 +N merged」badge，按下即可查看被合併的問題並 Unmerge。特殊情況：若目標問題被刪除，已併入的問題對觀眾仍然隱藏；主持人仍可看見它們，標示為「merged into a deleted question」並附 Unmerge 按鈕，因此不會有任何內容永久卡住。由 client 端執行。
- **限時 queue** — 開啟 queue 時，主持人選擇期限：1 小時、24 小時、7 日或永不過期。Queue 畫面顯示即時倒數。已過期或已關閉的 queue 為唯讀（不能發帖及投票，帖文仍可閱讀）。
- **🧠 Thought Heap** — 私人的快速記錄草稿區。按 header 的 🧠 圖示（數字 badge 顯示暫存想法的數目），輸入，按 Enter，想法即時存起，並標記當時所在的 queue。輪到自己時，在任何一項按 **→ Question**：它會以*草稿*形式載入輸入框（絕不自動發布），若身在別處，會先前往所標記的 queue。項目可即場編輯、刪除或一次過清除。**Heap 項目只存於 localStorage（`openq-heap`），絕不寫入 Gun graph；未成形的想法只留在自己的裝置上。**

所有管理狀態（`st/` node、`r/` 回覆、`p/` 待審、`meta.discussingKey`、`meta.slowModeSec`、`meta.moderated`、`meta.title`、`meta.desc`、`meta.mutedAuthors`、`a/` 作者 id、`st/<key>.mergedInto`）均為**附加式**：舊版本建立的 room 可繼續運作，只是沒有新欄位。

> **化名模型（請閱讀）：** OpenQ 屬於*化名*，並非無法關聯的匿名。瀏覽器會得到一個隨機 id（localStorage 的 `rg_vid`）；每條問題均蓋上此 id（位於 `t/<thread>/a/<postKey>`），並固定對應一個公開化名，例如「Clever Fox-7Q2」，令 app 及主持人可以知道哪些問題來自同一發送者。觀眾永遠看不見真實身分；但任何可讀取 Gun graph 的人（它是去中心化的，並對 peer 公開）均可將同一瀏覽器的帖文關聯起來。清除 localStorage 即可得到新身分。若需要真正無法關聯的匿名，請勿依賴此功能。
>
> **Client 端執行的注意事項：** Gun 沒有伺服器端的 TTL 或驗證，因此過期、關閉、慢速模式、隱藏、靜音、舉報、預先審核、合併、回覆（主持人及觀眾）、即時投票及投票額度，均為由各 client 執行的 UX 功能；經修改的 client 仍可讀寫。Host key 是共用 secret，並非密碼學驗證：任何可寫入 graph 的人均可覆寫 `meta.hostId`（last-writer-wins）並奪取主持權。請將以上一切視為管理上的便利，而非安全界線。

## 開始使用

```bash
npm install
npm run dev
```

開啟 [http://localhost:3000](http://localhost:3000)。

瀏覽器測試（亦為 `deploy.yml` 的 gate）：開啟 queue 即時成為主持人，無須重新載入。需要 Python 版 Playwright；在 localhost 上會封鎖 relay，因此不會向線上 graph 寫入任何內容。

```bash
npm run build
python3 test/serve-static.py 8977 out &
python3 test/host-controls.py http://localhost:8977
python3 test/room-interactions.py http://localhost:8977   # 投票、回覆、poll、隱藏、已回答、靜音，人人可見
python3 test/hydration.py http://localhost:8977   # 首次載入無 React error，不論訪客時鐘屬何年
```

## 設定

App 預設經 Dawn 自己的 Gun relay 同步，即 `https://openmic-relay.gowithin.workers.dev/gun`（`src/libs/peers.js`）。如要改用自己的 relay：

```bash
# .env.local
NEXT_PUBLIC_GUN_PEERS=https://your-relay.example.com/gun
```

（多個 relay 以逗號分隔；Gun 的 mesh 會使用當時可連接者。）此值於 build 時寫入。GitHub 部署並無設定此值，因此 production 使用預設值：更換 relay 應改 `src/libs/peers.js`，而非託管平台的 dashboard。請勿列入第三方社群 relay；以往列出的四個均已失效，而無人察覺。

`npm run relay:check` 從線上網站的 JavaScript 讀出 relay，經一個 WebSocket 寫入，再於另一個等待該值。若沒有任何 relay 能同步，則以 exit 1 結束。`.github/workflows/relay-watch.yml` 每 30 分鐘及每次部署後執行一次。若網站的頁面或檔案無法讀取（部署仍在擴散），會在最多 2 分鐘內重新讀取，其後才算紅色。

## 自行託管 relay

Relay 為 [openmic-relay](https://github.com/hectorchanht/openmic-relay)：以 Cloudflare Worker + Durable Object 運行真正的 Gun mesh，graph 以 journal 形式寫入 DO storage，歷史紀錄因此不受重啟影響。Push 至其 `main` 即會部署。`GET /healthz` 回報其狀態。自行運行的步驟：

1. 將 [openmic-relay](https://github.com/hectorchanht/openmic-relay) 部署至自己的 Cloudflare 帳戶（`npx wrangler deploy`，無 build step）。
2. 將 `NEXT_PUBLIC_GUN_PEERS` 設為 `https://your-relay/gun`，然後重新 build。

## 技術

- [Next.js](https://nextjs.org) 14 + React 18
- [Chakra UI](https://chakra-ui.com) 版面（自訂、以深色為先的 glassmorphism 主題）
- [@dawn-studio/components](https://www.npmjs.com/package/@dawn-studio/components) 提供所有控制項：button、field、badge、tooltip、dialog、toast（顏色見 `src/styles/kit.css`）
- [Gun.js](https://gun.eco)（+ SEA 作用戶驗證）作去中心化儲存
- [Jotai](https://jotai.org) 管理狀態
- [Framer Motion](https://www.framer.com/motion/) 製作卡片動畫

## 授權

MIT — 見 [LICENSE](LICENSE)。
