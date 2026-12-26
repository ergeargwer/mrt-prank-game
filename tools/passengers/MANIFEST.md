# Ara 乘客量產 MANIFEST（24 人）

產出日期 2026-12-26。20 名新乘客（spawn index 0,1,2,3,5,7,8,10,12,13,14,15,16,17,18,19,20,21,22,23）
+ 既有 4 名（4/6/9/11，僅 meshopt 壓縮覆寫）。參數 JSON 在本目錄 `passenger-<index兩位數>.json`（可重跑）。

## 管線（每名新乘客）

1. `ARA3D_TELEMETRY=0 node /tmp/ara-pkg/package/dist/cli.js export --params tools/passengers/passenger-XX.json --formats glb --detail low --animations idle --out <orig>`
   （asian=1、detail low、rig game_lite、faceShapes/speechShapes false、teeth none、tongue false；
   分件服裝必須 `outfit:"none"`，否則 top/bottom 被預設服裝覆蓋）
2. `npx --yes @gltf-transform/cli@4 simplify orig simplified --ratio <9000/原始面數, 迭代校正> --error 0.005`
3. `python3 tools/optimize-ara-model.py orig simplified optimized passenger-XX`
   （atlas 合併；OPAQUE 平鋪紋理 repeat-bake 進 opaque atlas，2026-12-26 新增）
4. `npx --yes @gltf-transform/cli@4 meshopt optimized public/models/passenger-XX.glb --level medium`
   （EXT_meshopt_compression + KHR_mesh_quantization；遊戲端 AraPassenger 已 setMeshoptDecoder）

## 量測表

| index | 標籤 | 年齡性別 | 身高m | 服裝/攜帶 | 三角面 | KB | primitives | 檔名 |
|---|---|---|---|---|---|---|---|---|
| 0 | student male 高中男生 | 17M | 1.65 | school_shirt 白 + trousers 藍灰, backpack | 9,468 | 236 | 2 | `passenger-00.glb` |
| 1 | student female 高中女生(坐) | 16F | 1.57 | school_shirt 淺藍 + trousers 紫灰, phone | 9,538 | 324 | 3 | `passenger-01.glb` |
| 2 | elder male 年長男(坐) | 72M | 1.58 | camp_shirt 淺綠 + trousers 卡其灰, baseball_cap | 9,984 | 352 | 3 | `passenger-02.glb` |
| 3 | middleage female 中年女(坐) | 58F | 1.51 | female_elegantsuit01 梅紫洋裝, handbag | 9,338 | 317 | 3 | `passenger-03.glb` |
| 4 | commuter male 通勤男(既有) | 45M | 1.74 | male_casualsuit03, backpack | 10,788 | 297 | 4 | `passenger-b.glb` |
| 5 | office male 上班族男 | 28M | 1.74 | male_elegantsuit01 深藍西裝, briefcase | 9,329 | 329 | 5 | `passenger-05.glb` |
| 6 | wife 采吟(既有) | 50F | 1.61 | oversized_tee+cargo_pants+racing_jacket 青, handbag+fedora | 11,743 | 358 | 5 | `wife.glb` |
| 7 | young office female 年輕上班女(12人坐) | 24F | 1.71 | silk_blouse 薰衣草 + trousers 灰, handbag | 9,279 | 302 | 4 | `passenger-07.glb` |
| 8 | sport male 運動男 | 35M | 1.83 | football_shirt 紅 + cargo_shorts 黑, backpack | 10,000 | 236 | 2 | `passenger-08.glb` |
| 9 | office female 上班族女(既有) | 32F | 1.73 | toigo_female_suit 灰藍, handbag+heels | 11,414 | 360 | 4 | `passenger-a.glb` |
| 10 | elder female 年長女(坐) | 70F | 1.51 | oversized_tee 陶土粉 + cargo_pants 灰綠, straw_tote | 9,371 | 322 | 3 | `passenger-10.glb` |
| 11 | elder female 年長女(既有) | 68F | 1.63 | female_casualsuit01 駝, straw_tote | 10,254 | 314 | 3 | `passenger-c.glb` |
| 12 | university male 大學生男 | 19M | 1.67 | oversized_tee 黑 + baggy_jeans 牛仔藍, backpack+headphones | 9,568 | 232 | 2 | `passenger-12.glb` |
| 13 | university female 大學生女 | 21F | 1.62 | oversized_tee 薄荷綠 + cargo_shorts 牛仔藍, backpack | 9,529 | 321 | 3 | `passenger-13.glb` |
| 14 | elder male 退休男(坐) | 62M | 1.71 | male_casualsuit04 灰藍, phone | 9,660 | 311 | 4 | `passenger-14.glb` |
| 15 | office female 上班族女 | 38F | 1.69 | toigo_female_double-breasted_suit 深青灰, handbag | 9,804 | 294 | 4 | `passenger-15.glb` |
| 16 | worker male 勞工/技師男 | 48M | 1.78 | male_worksuit01 青灰工作服, baseball_cap | 9,336 | 361 | 3 | `passenger-16.glb` |
| 17 | middleage office female 中年上班女(坐) | 45F | 1.63 | toigo_female_suit 紫, handbag | 9,524 | 348 | 3 | `passenger-17.glb` |
| 18 | basketball male 籃球青年 | 24M | 1.86 | basketball_jersey 黃/藍 + cargo_shorts 藍, backpack | 9,487 | 216 | 2 | `passenger-18.glb` |
| 19 | casual female 休閒女 | 29F | 1.70 | female_casualsuit01 駝色, straw_tote | 9,230 | 314 | 3 | `passenger-19.glb` |
| 20 | middleage casual male 中年休閒男 | 55M | 1.78 | male_casualsuit05 棕, phone+baseball_cap | 9,719 | 332 | 3 | `passenger-20.glb` |
| 21 | student female 高中女生2 | 18F | 1.57 | school_shirt 白綠 + trousers 灰藍, backpack | 9,945 | 342 | 3 | `passenger-21.glb` |
| 22 | elder male 年長男2 | 75M | 1.60 | uniform_camp_shirt 米白 + trousers 灰, fedora01 | 9,294 | 258 | 5 | `passenger-22.glb` |
| 23 | sport female 運動女 | 34F | 1.71 | tank_top 青綠運動背心 + cargo_shorts 深藍, baseball_cap+phone | 9,715 | 316 | 3 | `passenger-23.glb` |

## 驗證結果

- 24 檔全部：skins=1、animations 含 Idle、EXT_meshopt_compression、primitives ≤5（新乘客 2–5）。
- 新乘客三角面 9,230–10,000（目標 8–10k 全數達成）。
- 總資產 7,567,948 bytes = 7.57 MB（新乘客 6.21 MB + 既有 4 名壓縮後 1.36 MB），< 12MB。
- 既有 4 名 meshopt 前後比對：joints 30、Idle channels（a/b/c 32、wife 31）、三角面、primitives 全數不變；
  大小 a 731→360KB、b 661→297KB、c 639→314KB、wife 737→358KB。
- 坐姿槽位 1,2,3,10,14,17（及 12 人模式坐姿 7）：無 backpack、無長裙/長洋裝（3/17 為及膝洋裝/裙裝），
  carry 為 handbag/straw_tote/phone/none。
- 預覽圖 `docs/screenshots/ara-roster-24.png`：Python 軟體渲染（tools/passengers/render-contact-sheet.py，
  CPU 蒙皮 Idle t=0.4s、正交正面、紋理重心取樣；headless Chrome 在此環境無法啟動）。
  另有 three.js 版 tools/passengers/contact-sheet.html 可於瀏覽器重產。

## 失敗/重試紀錄

- oversized_tee garmentStyles pattern "solid" 不合法（僅 jersey/camo/ankara）→ 改 color-only（10/12/13）。
- /tmp 為 512MB tmpfs 被既有檔案佔滿 → 工作目錄移至 ~/workspace/.ara-roster-work（22/23 首輪失敗主因）。
- 身高參數非線性：首輪出現 1.40m（01）與 1.97–2.22m（05/08/18）→ 調 height 重產，現 1.51–1.86m。
- prims=6：set_suit_tie（05）改 male_elegantsuit01；sport_socks 兩組 own 紋理（08/18）移除；
  cap+backpack+sneaker 三組 own（13/23）分別移除 cap / 改 carry phone。
- 首版預覽發現：top/bottom 未設 outfit:"none" 全變預設藍襯衫+灰褲（11 名重產）；
  face_mask 實為黑色頭套（16/19/20 移除，改帽子/髮型/髮色區分）；
  set_pantsuit outfitTint 未生效（17 改 toigo_female_suit）；female_sportsuit01 crop top 過短（23 改 tank_top+cargo_shorts）。
- 分件服裝平鋪紋理使 prims 升至 6–8 → optimize-ara-model.py 新增 repeat-bake atlas 合併，prims 降至 2–3。
