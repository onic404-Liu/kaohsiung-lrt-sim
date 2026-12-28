# 高雄輕軌 3D 駕駛模擬器｜十大超人氣車站精華線

線上試玩：https://kaohsiung-lrt-sim.o-corp.workers.dev

## 本機啟動預覽
```powershell
python -m http.server 8765 --bind 127.0.0.1 --directory "d:\00 AI folder\高雄輕軌\web"
```
然後用瀏覽器開啟 `http://127.0.0.1:8765`（或雙擊 `啟動模擬器.bat`）。

## 操作說明
- **左側直立單柄主控推桿（`P4..P1 / N / B1..B4` + 獨立紅色 `EB`）**
  - 滑鼠拖曳／手機單指上下滑動／滾輪微調／直接點選段位。
  - 鍵盤：`W` / `↑` 上推加速、`S` / `↓` 下拉煞車（按住 `Shift` 微調）、`A` / `D` 切換段位、`X` 回 `N` 惰行、`E` 緊急煞車 `EB`。
- **情境互動與防呆**
  - `Space`：鳴放高雄輕軌雙響警鈴（接近路口或闖入車輛時提前鳴鈴加分 +10）。
  - `🚪 車門`：僅於停妥月台停車範圍且速度為 `0` 時亮起可點（或按 `Enter`），開門上下客並升起車頂快充集電弓。
  - `F / R` 換向（於 `⚙ 設定` 內）：行進中（`> 0.1 km/h`）自動鎖定反灰。
- **自由視角調整**
  - 右上 `📹 視角 ▾` 展開選單直達 `駕駛座 (1) / 車頭 (2) / 側視環繞 (3) / 尾端 (4) / 車廂 (5)`（或按 `C` 循環）。
  - 在 3D 畫布上滑鼠左鍵拖曳／手機單指滑動可自由轉頭或 360° 環繞看車，雙擊畫面或按 `V` 平滑回正。
- **系統設定（右上 `⚙ 設定`）**
  - 畫質（最高 / 次高 / 一般）、選站與順逆行切換、測試漫遊（搭配右上 `1x / 2x / 3x` 時間倍速）、限速輔助、3D 駕駛室窗框開關、音效開關與 FPS 效能資訊。

## 3D 資產與資料來源
- Blender 5.3 產製 6 套 PBR `.glb` 資產（[scripts/build_citadis305.py](scripts/build_citadis305.py)、[scripts/build_ultra_assets.py](scripts/build_ultra_assets.py)），並以 Three.js 分塊 `InstancedMesh` 與 `Sky` + 半解析度 `UnrealBloomPass` 渲染。
- `© OpenStreetMap contributors` 與高雄環狀輕軌公開站點特色；詳見 [docs/data_sources_and_notes.md](docs/data_sources_and_notes.md)。
