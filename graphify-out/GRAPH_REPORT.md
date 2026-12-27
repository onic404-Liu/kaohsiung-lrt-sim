# Graph Report - 高雄輕軌  (2026-12-28)

## Corpus Check
- Large corpus: 24 files · ~541,434 words. Semantic extraction will be expensive (many Claude tokens). Consider running on a subfolder.

## Summary
- 211 nodes · 423 edges · 8 communities (7 shown, 1 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 19 edges (avg confidence: 0.83)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- 主駕駛引擎與音效物理
- OSM 資料處理與影格打包腳本
- 核心模組：路線、列車與車流
- GitHub Pages 自動部署流程
- Blender 預渲染建模管線（舊版）
- 影格 Manifest 與座標設定
- 模組化街景與地形生成
- 專案文件、功能概念與資料來源

## God Nodes (most connected - your core abstractions)
1. `LrtTop10Simulator` - 36 edges
2. `main()` - 16 edges
3. `buildModularWorld()` - 16 edges
4. `getPoseAtS()` - 14 edges
5. `main()` - 9 edges
6. `LrtAudio` - 9 edges
7. `main()` - 7 edges
8. `buildDetailedC5DreamMall()` - 7 edges
9. `buildAllHeroStations()` - 7 edges
10. `route` - 7 edges

## Surprising Connections (you probably didn't know these)
- `十大超人氣車站精華線 (Three.js 模組化即時 3D)` --inspired_by--> `OpenStreetMap / Overpass API 圖資 (2026/12)`  [INFERRED]
  web/index.html → docs/data_sources_and_notes.md
- `README.md (專案操作說明)` --references--> `data_sources_and_notes.md (資料依據與核對紀錄)`  [EXTRACTED]
  README.md → docs/data_sources_and_notes.md
- `buildModularWorld()` --calls--> `getBiomeAtS()`  [EXTRACTED]
  web/modules/scenery.js → web/modules/route_top10.js
- `buildAllHeroStations()` --calls--> `getPoseAtS()`  [EXTRACTED]
  web/modules/stations.js → web/modules/route_top10.js
- `createCityTraffic()` --calls--> `getPoseAtS()`  [EXTRACTED]
  web/modules/traffic.js → web/modules/route_top10.js

## Import Cycles
- None detected.

## Communities (8 total, 1 thin omitted)

### Community 1 - "OSM 資料處理與影格打包腳本"
Cohesion: 0.10
Nodes (15): bleed_rgb_into_transparent_sky(), main(), write_pack(), process_one_frame(), dist_point_to_segment(), main(), min_dist_to_corridor(), to_xy() (+7 more)

### Community 2 - "核心模組：路線、列車與車流"
Cohesion: 0.12
Nodes (25): COMPLAINTS, createPlayerTrain(), createTop10Signals(), curvatureAtS(), getBiomeAtS(), getSpeedLimitAtS(), getZoneLabelAtS(), pointOffsetAtS() (+17 more)

### Community 3 - "GitHub Pages 自動部署流程"
Cohesion: 0.08
Nodes (24): concurrency, cancel-in-progress, group, environment, runs-on, steps, name, url (+16 more)

### Community 4 - "Blender 預渲染建模管線（舊版）"
Cohesion: 0.12
Nodes (10): add_box_in_bm(), add_strip_along_sampler(), build_rain_tree_prototype(), clear_scene(), extrude_polygon_prism(), main(), get_color_mat(), make_mat() (+2 more)

### Community 5 - "影格 Manifest 與座標設定"
Cohesion: 0.11
Nodes (18): crossings, depth_resolution, frames, origin, lat, lon, plus_code, packs (+10 more)

### Community 6 - "模組化街景與地形生成"
Cohesion: 0.33
Nodes (15): elevationAtS(), getPoseAtS(), buildExtrudedWall(), buildModularWorld(), buildRibbonGeometry(), isNearCrossing(), isNearStation(), mulberry32() (+7 more)

### Community 7 - "專案文件、功能概念與資料來源"
Cohesion: 0.15
Nodes (13): C28 高雄高工 ➔ C27 灣仔內 (Blender 預渲染舊版), 六種視角切換 (前/左/右/俯視/後/車廂), 高雄輕軌專用五態白燈號誌, OpenStreetMap / Overpass API 圖資 (2026/12), 三檔畫質切換 (最高/次高/一般), 自由選站 / 跳站彈窗, Google 空照與街景結構觀察 (2024/07–2026/01), 測試漫遊模式 (1×/2×/3× 倍速自動巡航) (+5 more)

## Knowledge Gaps
- **9 isolated node(s):** `README.md (專案操作說明)`, `Google 空照與街景結構觀察 (2024/07–2026/01)`, `C28 高雄高工 ➔ C27 灣仔內 (Blender 預渲染舊版)`, `手機右下角單拇指圓弧推桿 (加速/N/煞車/EB)`, `六種視角切換 (前/左/右/俯視/後/車廂)` (+4 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 65 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **1 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `LrtTop10Simulator` connect `主駕駛引擎與音效物理` to `核心模組：路線、列車與車流`?**
  _High betweenness centrality (0.079) - this node is a cross-community bridge._
- **What connects `README.md (專案操作說明)`, `Google 空照與街景結構觀察 (2024/07–2026/01)`, `C28 高雄高工 ➔ C27 灣仔內 (Blender 預渲染舊版)` to the rest of the system?**
  _9 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `主駕駛引擎與音效物理` be split into smaller, more focused modules?**
  _Cohesion score 0.13107822410147993 - nodes in this community are weakly interconnected._
- **Why does `buildModularWorld()` connect `模組化街景與地形生成` to `主駕駛引擎與音效物理`, `核心模組：路線、列車與車流`?**
  _High betweenness centrality (0.022) - this node is a cross-community bridge._
- **Should `OSM 資料處理與影格打包腳本` be split into smaller, more focused modules?**
  _Cohesion score 0.10317460317460317 - nodes in this community are weakly interconnected._
- **Why does `getPoseAtS()` connect `模組化街景與地形生成` to `主駕駛引擎與音效物理`, `核心模組：路線、列車與車流`?**
  _High betweenness centrality (0.017) - this node is a cross-community bridge._
- **Should `核心模組：路線、列車與車流` be split into smaller, more focused modules?**
  _Cohesion score 0.11742424242424243 - nodes in this community are weakly interconnected._