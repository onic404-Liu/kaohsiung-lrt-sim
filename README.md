# 高雄輕軌模擬器（C28 高雄高工站 ➔ C27 灣仔內站）

啟動本機預覽伺服器：
```powershell
python -m http.server 8080 --directory "d:\00 AI folder\高雄輕軌\web"
```
然後用瀏覽器開啟 `http://localhost:8080`。

## 操作說明
- **桌機鍵盤**
  - `W` / `↑`：推電門加速（`P1`～`P4`）
  - `S` / `↓`：減速煞車（`B1`～`B5`）
  - `X`：回到惰行滑行（`N`）
  - `E`：緊急煞車（`EB`）
  - `Space`：鳴放高雄輕軌雙響警鈴「叮噹！」
  - `R`：重新回到 C28 高雄高工站發車
- **手機／觸控**
  - 點選畫面下方電門／煞車一體桿檔位按鈕或「加速／煞車／N 惰行／警鈴」。

## 資料來源與標註
- `© OpenStreetMap contributors`（Overpass API，2026 年 12 月擷取）
- Google Maps 空照圖與街景僅供人工肉眼觀察結構、樓層與色調（拍攝年月 2024/07～2026/01），未擷取作為貼圖。
- 詳見 [data_sources_and_notes.md](file:///d:/00%20AI%20folder/高雄輕軌/docs/data_sources_and_notes.md)。
