# Neo-Kaohsiung 2099｜3D 賽博城市高空軌道模擬器 開發交接手冊

> 最後更新：2026-12-29  
> 適用對象：下一階段接手開發的 AI Agent 或開發者

---

## 1. 專案目標與架構定位

本專案將原本單檔版 `web/cyber.js`（約 1.1 km × 1.1 km）重構為可擴展至「**超巨大賽博立體都會**」的 **TypeScript + Vite + Three.js** 模組化架構，同時**100% 維持與既有寫實輕軌版（`web/index.html`）及靜態部署（`啟動模擬器.bat`、Cloudflare Workers `wrangler.jsonc`、GitHub Pages `.github/workflows/pages.yml`）完全相容**。

- **開發模式**：原始碼位於 `src/cyber/`，透過 Vite HMR（`cyber-dev.html`）進行 0.1 秒熱重載與 `tsc --noEmit` 嚴格型別檢查。
- **發佈模式**：執行 `npm.cmd run build` 會自動打包成單一 ESM bundle 覆寫至 `web/cyber.js`（內含 Three.js，可離線運作），所有既有靜態頁與部署設定無需更改。

---

## 2. 核心檔案與模組結構

| 路徑 | 職責說明 |
| :--- | :--- |
| `package.json` / `tsconfig.json` / `vite.config.ts` | TypeScript + Vite 建置與腳本設定（輸出 `web/cyber.js`） |
| `cyber-dev.html` | Vite 開發熱重載入口（`http://127.0.0.1:5173/cyber-dev.html`） |
| `web/cyber.html` / `web/cyber.css` | 正式版頁面與賽博 HUD 樣式（載入打包後的 `web/cyber.js`） |
| `web/data/cyber_network.json` | **資料驅動**的城區、樞紐、3D 支線控制點與空中看板設定 |
| `scripts/validate_cyber_network.py` | 軌道拓樸強連通性＋Centripetal Catmull-Rom 曲率／彎折角／坡度驗證腳本 |
| `scripts/build_cyber_train.py` | Blender 5.3 多節獨立鉸接磁浮列車產製腳本（已移除 `read_factory_settings` 以防中斷 live MCP） |
| `src/cyber/types.ts` | 全專案資料型別定義 |
| `src/cyber/main.ts` | `CyberScenicSim` 主控器：場景初始化、600 輛深淵飛車光流、自由視角旋轉／縮放／自動環繞、效能採樣 |
| `src/cyber/city_chunks.ts` | `GROUND_Y = -320m`、2D 空間雜湊避障（`TrackClearanceGrid`）、500m × 500m 區塊串流（`CityChunkManager`）、5 種建築原型 `InstancedMesh`、軌道下方底層高樓海、遠景天際線剪影環 |
| `src/cyber/track_network.ts` | 載入 JSON 建構 `CatmullRomCurve3` 路網、跨軌無縫取樣、發光肋框合併為 2 個 `InstancedMesh` |
| `src/cyber/articulated_train.ts` | 5 節獨立 3D 鉸接列車（`Car_0 / Coupler_0 / Car_1 / Coupler_1 / Car_2`），支援單體 GLB 自動按 Z 區間拆節快取與跨分岔回溯 `prevTrack` |
| `src/cyber/traffic_ai.ts` | AI 磁浮列車群、ATC 同向跟車防撞、3D 同高度層零重疊硬鎖、AI 3 秒防死鎖脫困 |
| `src/cyber/visuals.ts` | 黃昏天空 Shader、光軌流光貼圖、3 套高密建築立面貼圖（`repeat.y = 3.5`）、320m 深淵發光街道棋盤貼圖 |
| `src/cyber/hud.ts` | 五向分岔導航器、3D 投影標籤、離地海拔（`y - GROUND_Y`）與右上角即時效能監控膠囊（FPS / DC / Tri / Chunks / 棟數） |
| `src/cyber/audio.ts` | Web Audio 操作與切軌提示音效 |

---

## 3. 本階段已建立的硬性工程規範（請務必遵守）

### 3.1 軌道幾何紅線（由 `validate_cyber_network.py` 自動把關）
- **最大單次彎折角**：嚴格 `<= 70°`（目前全城 11 條支線均在 `11.8° ～ 29.9°`）。
- **最小 3D 轉彎半徑 $R_{\min}$**：嚴格 `>= 95m`（目前全城均在 `101.0m ～ 217.3m`）。
- **最大坡度**：建議 `<= 28°`（目前 `0.6° ～ 16.0°`）。
- **圖拓樸**：所有樞紐必須構成強連通圖，絕不可出現死路或孤島；同一樞紐出口方向鍵（`up/down/left/right/forward`）不可重複。

### 3.2 列車尺度與防撞／防卡死紅線（`traffic_ai.ts`）
- 3 節磁浮列車實際全長為 **`36.8m`**（車頭 `+8.2m` 至車尾 `-28.6m`，幾何中心偏移 `-10.2m`）。
- 防撞參數：`HARD_GAP = 46m`、`SAFE_GAP = 68m`、`DETECT_GAP = 145m`、`BODY_3D_CLEARANCE = 44m`。
- **立體交叉過濾**：所有 3D 防撞與硬鎖**必須**檢查垂直高度差 `|Δy| < 5.5m` 與側向距離 `< 7.5m`，絕不可讓不同高度層或平行軌道的列車互相誤擋。
- **防死鎖**：前車靜止時保留逼近底速至 `HARD_GAP`，且 AI 連續停滯 `> 3.0s`（非被玩家擋住時）自動低速脫困。

### 3.3 320m 超深淵城市尺度與長跑效能護欄
- 城市真實地面設於 **`GROUND_Y = -320m`**，軌道位於 `y = 6m ～ 66m`（目視離地 **`326m ～ 386m`**）。
- 軌道兩側摩天樓從 `-320m` 延伸至高空（總高 `355m ～ 495m`）；軌道正下方（26m 內）填充頂部不超過 `y = -18m` 的底層高樓海（確保離最低軌道保留 `24m+` 垂直淨空）。
- 所有 Chunk 離開視野必須嚴格 `dispose()` 各自的 `InstancedMesh`（5 套原型幾何與材質共用不銷毀）。
- 所有 UV 位移與時間相位一律 `% 1` 或 `% (Math.PI * 200)` 歸一化，防止長時間掛機浮點精度漂移。
- `renderer.info.autoReset = false` 並在每幀 `loop()` 開頭呼叫 `reset()`，確保在 `EffectComposer` 多 Pass 下仍顯示整幀真實 Draw Calls 與三角形數。

---

## 4. 開發環境與常用指令（Windows 注意事項）

> ⚠️ 本機 PowerShell 預設禁止執行 `.ps1` 腳本，請一律使用 **`npm.cmd` / `npx.cmd`** 取代 `npm` / `npx`。

```powershell
# 1. 啟動 Vite 熱重載開發伺服器（開啟 http://127.0.0.1:5173/cyber-dev.html）
npm.cmd run dev

# 2. TypeScript 嚴格型別檢查
npm.cmd run typecheck

# 3. 正式打包輸出至 web/cyber.js（相容原本 cyber.html 與線上部署）
npm.cmd run build

# 4. 驗證軌道網路拓樸、最大彎折角（<=70°）與最小轉彎半徑（R>=95m）
npm.cmd run validate:network

# 5. 本機靜態預覽（模擬線上部署環境，開啟 http://127.0.0.1:8766/cyber.html）
python -m http.server 8766 --bind 127.0.0.1 --directory "D:\00 AI folder\高雄輕軌\web"
```

### 外部工具與已安裝外掛
- **Blender 5.3 + Blender MCP**：用於製作巨型地標與高精細載具 `.glb`。（若重開 Blender 請確認 MCP Addon 已啟用連線）
- **Chrome DevTools Plugin**：已安裝，可在 Phase 2 擴大城市規模時進行真實 GPU 效能剖析與記憶體快照除錯。

### 目前遊戲內操作快捷鍵
- `↑ ↓ ← →` / `Space`（或點擊畫面光軌標籤／上方五向導航）：選擇前方分岔路線
- `W` / `S`（或左側推桿）：手動加減速（右上可切換「巡航：開／關」）
- `C`：切換「第一人稱駕駛座」／「第三人稱追尾全車」
- `R`（或右上 `🎬 自動環繞`）：開啟／關閉 360° 自動環繞＋呼吸式縮放特寫
- **滑鼠左鍵拖曳／單指拖曳**：自由旋轉視角；**滑鼠滾輪／雙指捏合**：無段縮放（追尾 `9m ～ 58m` / 駕駛座 FOV `42° ～ 85°`）；**雙擊畫面或按 `V`**：回正視角

---

## 5. 下一階段接續開發路線圖（Phase 2 → 4）

### Phase 2：超大城市倍增與地標（建議下一步直接開工）
- [ ] **擴張路網規模**：在 `web/data/cyber_network.json` 擴充至 **6～8 個主題城區、20～30 座立體樞紐、50～70 條支線**（涵蓋亞灣星港、85 雲端超塔、愛河霓虹運河、鹽埕賽博夜市聚落、前鎮巨構工業港、壽山生態穹頂），海拔高度延伸至 **`+160m`**（離地近 `500m`！），並全部通過 `npm.cmd run validate:network`。
- [ ] **Blender MCP 巨型地標**：製作 3～5 座專屬 `.glb` 地標（如 85 雲端雙塔、跨海光軌斜張橋、壽山透明生態穹頂、巨型工業龍門吊），註冊進 `cyber_network.json` 的 `landmarks` 陣列。
- [ ] **動態立體交通號誌與光閘**：在每個樞紐分岔口加入進站光門、紅／綠／金動態號誌燈箱、限速光環（外框 `InstancedMesh`，燈號 `instanceColor` 控制）。

### Phase 3：城市活度與動態氛圍
- [ ] **動態日夜與天氣循環**：黃昏夕陽 → 霓虹深夜 → 賽博微雨（GPU 雨絲粒子＋強化反光）→ 晨霧破曉，提供 HUD 一鍵切換或自動循環。
- [ ] **高空特殊載具**：緩慢巡航的巨型全息廣告飛船、無人機群、高層穿梭艇。
- [ ] **分層 Web Audio 空間音效**：依離地高度與速度動態混音（高空風切、磁浮低鳴、低空都市脈動）。

### Phase 4：探索導航與輕度玩法
- [ ] **全息城市航圖（按 `M`）**：2.5D/3D 全城軌道地圖，可點選任一城區／地標設為目的地，系統以 Dijkstra/A* 在分岔口 HUD 金色高亮建議轉彎方向。
- [ ] **地標探索圖鑑與可選任務模式**：自由漫遊打卡解鎖＋可選「高空觀光專列／快遞停靠站」模式。
- [ ] **畫質分級檔位**：最高／次高／一般（自動調整 `viewRadius`、Bloom、深淵飛車數量以適配文書筆電與行動端）。

---

## 6. 交接時專案狀態備忘
- `0530bd9`：已完成 Phase 1 全套 TypeScript + Vite 重構、500m 區塊串流、320m 深淵城市與 600 輛飛車光流、5 節鉸接列車、平滑大圓弧路網（彎折 `<= 70°`、`R >= 95m`）與自由環繞運鏡。
- `e6acf42`：已完成 `src/cyber/traffic_ai.ts` 的「立體上下層防誤擋（`|Δy| < 5.5m`）＋ AI 3 秒防死鎖」修正、重新打包 `web/cyber.js`，並新增本交接手冊。
- **尚未重匯出的資產備忘**：`web/models/cyber_maglev.glb` 目前仍為單體 GLB，執行期由 `src/cyber/articulated_train.ts` 自動依 Z 區間拆節並快取共享，畫面正常；後續開啟 Blender MCP 時可直接執行已修正的 `scripts/build_cyber_train.py` 輸出原生 5 節物件版 GLB（`articulated_train.ts` 已預先支援直接讀取）。
- **本機預覽**：先前開啟的 `8766` 背景預覽伺服器已停止，接手後請依第 4 節指令重新啟動 `npm.cmd run dev` 或 `python -m http.server 8766`。
- **遠端同步**：本次交接已推送至 `origin/main`（`https://github.com/onic404-Liu/kaohsiung-lrt-sim.git`）；push 至 `main` 會自動觸發 GitHub Pages 工作流（`.github/workflows/pages.yml`）部署 `./web`。
