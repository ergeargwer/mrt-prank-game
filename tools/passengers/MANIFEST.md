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

## 第二池（passenger-24 … passenger-47，2026-12-26 新增）

同上管線（ara tgz 重新解壓至 `~/workspace/.ara-pool2-work/ara-pkg`，工作目錄 `~/workspace/.ara-pool2-work`）。
seed = 2400 + index、asian=1；身高為原始匯出 GLB 的 POSITION bbox Y 量測（最終檔已量化，不可直接量）。

| index | 標籤 | 年齡性別 | 身高m | 服裝/攜帶 | 三角面 | KB | primitives | 檔名 |
|---|---|---|---|---|---|---|---|---|
| 24 | 高中女生 | 15F | 1.51 | school_shirt + trousers, carry=backpack, hair=elvs_double_mh_braid #201410 | 10,095 | 337 | 3 | `passenger-24.glb` |
| 25 | 高中男生 | 16M | 1.65 | school_shirt + trousers, carry=backpack, hair=short02 #17120e | 9,854 | 289 | 3 | `passenger-25.glb` |
| 26 | 上班族女（坐） | 27F | 1.65 | silk_blouse + trousers, carry=handbag, hair=toigo_curled_under_bob #3a2317 | 9,727 | 304 | 3 | `passenger-26.glb` |
| 27 | 上班族男（坐） | 41M | 1.75 | male_elegantsuit01 #3d3d42, watch, carry=briefcase, hair=short03 #222222 | 9,247 | 278 | 3 | `passenger-27.glb` |
| 28 | 年長女（坐） | 78F | 1.51 | oversized_tee + cargo_pants, carry=straw_tote, hair=rehmanpolanski_hair_bun_brown #d8d8d8 | 9,820 | 322 | 3 | `passenger-28.glb` |
| 29 | 年長男（坐） | 80M | 1.59 | camp_shirt + trousers, fedora_cocked, carry=none, hair=short01 #cfcfcf | 9,942 | 364 | 3 | `passenger-29.glb` |
| 30 | 觀光客女 | 33F | 1.68 | tropical_short_shirt + resort_shorts, carry=backpack, hair=long01 #4a2c17 | 10,042 | 355 | 3 | `passenger-30.glb` |
| 31 | 觀光客男 | 36M | 1.78 | tropical_short_shirt + cargo_shorts, sunglasses, carry=backpack, hair=waves #2b1a10 | 9,488 | 305 | 2 | `passenger-31.glb` |
| 32 | 運動女（坐） | 26F | 1.72 | tank_top + cargo_shorts, carry=phone, hair=ponytail01 #30180c | 9,266 | 311 | 3 | `passenger-32.glb` |
| 33 | 運動男 | 29M | 1.81 | football_shirt + cargo_shorts, carry=backpack, hair=skin_cut #0b0b0b | 9,379 | 209 | 2 | `passenger-33.glb` |
| 34 | 女技師（坐） | 44F | 1.64 | uniform_shirt_long + fatigue_pants, gloves, carry=none, hair=toigo_inverted_bob_with_bangs #241a12 | 10,066 | 284 | 3 | `passenger-34.glb` |
| 35 | 外送/勞工男 | 38M | 1.77 | uniform_shirt + cargo_pants, carry=backpack, hair=buzz #191919 | 9,294 | 235 | 2 | `passenger-35.glb` |
| 36 | 大學生女 | 20F | 1.59 | oversized_tee + baggy_jeans, carry=backpack, hair=braid01 #5c3317 | 9,944 | 311 | 3 | `passenger-36.glb` |
| 37 | 大學生男 | 22M | 1.74 | oversized_tee + cargo_shorts, carry=backpack, hair=crop_taper #100c08 | 9,373 | 224 | 2 | `passenger-37.glb` |
| 38 | 中年女 | 52F | 1.58 | female_elegantsuit01 #66785a, carry=handbag, hair=toigo_inverted_bob #3f2a1e | 9,696 | 289 | 3 | `passenger-38.glb` |
| 39 | 中年男（坐） | 58M | 1.74 | male_casualsuit02 #5a6e5a, carry=phone, hair=short04 #555049 | 9,300 | 348 | 3 | `passenger-39.glb` |
| 40 | 年輕休閒女（坐） | 23F | 1.64 | oversized_tee + resort_shorts, carry=straw_tote, hair=culturalibre_hair_01 #6b3a1f | 8,834 | 364 | 3 | `passenger-40.glb` |
| 41 | 年輕休閒男（坐） | 25M | 1.80 | camp_shirt + resort_shorts, carry=phone, hair=culturalibre_hair_02 #1f150d | 9,169 | 326 | 3 | `passenger-41.glb` |
| 42 | 年長女（坐） | 66F | 1.56 | silk_blouse + trousers, carry=handbag, hair=bob02 #b0aca6 | 9,718 | 292 | 3 | `passenger-42.glb` |
| 43 | 年輕媽媽（坐） | 34F | 1.66 | oversized_tee + cargo_pants, carry=straw_tote, hair=ponytail01 #40260f | 9,258 | 326 | 3 | `passenger-43.glb` |
| 44 | 上班族女（坐） | 31F | 1.73 | toigo_female_suit #8c4a5a, carry=handbag, hair=toigo_blunt_bob_with_bangs #180f0a | 9,135 | 361 | 3 | `passenger-44.glb` |
| 45 | 上班族男（坐） | 33M | 1.80 | toigo_male_double-breasted_suit #4a3b31, watch, carry=briefcase, hair=short01 #0f0f12 | 10,103 | 365 | 3 | `passenger-45.glb` |
| 46 | 高中女生 | 17F | 1.58 | school_shirt + trousers, carry=backpack, hair=elvs_reverse_french_braid_bun #26160d | 10,106 | 338 | 3 | `passenger-46.glb` |
| 47 | 年長男（坐） | 71M | 1.62 | uniform_camp_shirt + trousers, baseball_cap, carry=phone, hair=none #cccccc | 9,297 | 221 | 2 | `passenger-47.glb` |

### 第二池驗證

- 24 檔全部：skins=1、animations 含 Idle、EXT_meshopt_compression（+ KHR_mesh_quantization）、primitives 2–3（≤5）。
- 三角面 8,834–10,106（約 9–10k；24/30/34/45/46 略高於 10k，simplify error 上限所致）、每檔 209–365 KB（≤~370KB）。
- 總大小 7,535,332 bytes = 7.54 MB。
- 實際身高 1.51–1.81m（全數在 1.50–1.88m 內）；長輩（28/29/42/47）灰白髮。
- 可坐姿（無 backpack、無長裙/長洋裝）14 名：26、27、28、29、32、34、39、40、41、42、43、44、45、47
  （44 為及膝裙裝，比照第一池 17 的坐姿認定；38 為及膝洋裝未列入）。
- 預覽：軟體渲染 contact sheet（Idle t=0.4s）人工檢查 24 名外觀彼此不同、無頭套/缺件，
  圖檔在工作目錄 `~/workspace/.ara-pool2-work/pool2-contact2.png`（未入 repo）。

### 第二池失敗/重試紀錄

- simplify ratio 非線性：首輪多名落在 10.2–12.2k 面 → ratio 以 (9500/實際面數)^1.7 迭代校正（最多 5 輪，46 號）；
  40 號首輪 377KB 超標 → 降 ratio 至 8,834 面 / 364KB。
- 身高迭代：25（1.61→1.65）、28（1.48→1.51，兩次調整）、42（1.50→1.56）調整 height 參數重匯出。
- 預覽檢查後重產 4 名：45 suit_shirt_tie 軀幹缺失（只剩領口+領帶）→ 改 toigo_male_double-breasted_suit；
  34 bob01 髮型遮住整張臉 → 改 toigo_inverted_bob_with_bangs；
  38 female_casualsuit02 為連身短褲、不合 52 歲標籤 → 改 female_elegantsuit01；
  35 racer_casual_shirt 顏色未生效（灰色）→ 改 uniform_shirt 橘色。
- 無產出失敗者；24 名全數完成，未複製舊模型。

## 第三池（passenger-48 … passenger-149，2026-12-26 新增）

同上管線（工作目錄 `~/workspace/.ara-pool3-work`，ara CLI 沿用第二池 `~/workspace/.ara-pool2-work/ara-pkg`；
3 平行程序，seed = 4800 + index×13）。人偶池由 48 人擴至 150 人，強調各式多樣性（非上班族同質化）。
參數 JSON `passenger-48.json` … `passenger-149.json`；metadata `pool3-meta.json`
（陣列每筆 `{index,label,ageYears,massKg,canSit,tris,kb,prims}`，kb = KiB 四捨五入，massKg 依身高/體型估 45–80）。

### 類型分布（共 102 名，女 51／男 51，年齡 15–83）

| 類型 | 人數 | 備註 |
|---|---|---|
| 上班族 | 18 | 套裝/襯衫裙裝/商務休閒，briefcase/handbag/phone，2 名 backpack |
| 學生 | 12 | 高中制服 6＋大學生 6，含染髮、耳機 |
| 長輩 | 10 | 66–83 歲，灰白髮，fedora/棒球帽 |
| 制服族 | 10 | 保全 2（sheriff 近似）、醫護 2（scrub_top）、空服 2（絲質上衣＋鉛筆裙＋領巾）、廚師 2（chef_jacket＋chef_hat）、郵差 1、警察近似 1 |
| 觀光客 | 8 | 熱帶襯衫、相機/墨鏡配件，含非亞裔造型 |
| 運動員 | 8 | 足球/籃球/背心，高 muscle |
| 親子造型 | 6 | 年輕媽媽 3＋年輕爸爸 3 |
| 勞工技師 | 6 | worksuit/uniform＋手套，含反光背心＋工地帽 1 |
| 休閒市民 | 6 | casualsuit/休閒分件 |
| 外送員 | 4 | 鮮色 uniform＋棒球帽，1 名 carry=parcel |
| 藝術家 | 4 | 染髮、相機/耳機 |
| cosplay 風 | 4 | 粉色西裝、techwear＋mohawk、晚禮服、彩色造型 |
| 孕婦造型 | 3 | weight 0.84–0.90 體型參數近似 |
| 僧侶/修女近似 | 3 | clerical_shirt 深色＋長裙近似（canSit=false 1 名） |

族裔參數：asian=1 共 95 名、caucasian 3 名、african 4 名（觀光客/運動員/cosplay）。
canSit：true 60 名、false 42 名（backpack/parcel、鉛筆中長裙/長裙、及地洋裝、晚禮服為 false）。

### 第三池驗證

- 102 檔齊全：全部 skins=1、animations 含 Idle、EXT_meshopt_compression（+ KHR_mesh_quantization）、
  primitives 2–3（≤5；2 prims 32 名、3 prims 70 名）。
- 三角面 9,123–10,296（約 9–10k）、每檔 208–446 KB（KiB，<450KB）。
- 總大小 31,235,124 bytes = 31.24 MB（29.79 MiB）；全池 150 人資產約 46.3 MB。
- 實際身高（原始匯出 bbox Y）1.495–1.833m，全數在 1.45–1.90m 內。
- 分件服裝全數 `outfit:"none"`；未使用 face_mask、sport_socks、set_suit_tie。

### 第三池失敗/重試紀錄

- pilot 先行驗證 25 組未用過服裝/髮型（scrub/chef/sheriff/clerical/techwear/鉛筆裙/afro/cornrows 等）：
  color-only garmentStyles（不帶 pattern）全數匯出成功。
- 身高參數斜率實測約 1.14–1.20 m/unit（非先前推估 0.5）：修正初始公式與迭代步長後，
  全程僅 15 次身高重匯出（首批 4 名在修正前各重匯出 3 次，身高仍在界內保留）。
- simplify ratio 迭代共 78 次額外管線重跑（面數校正為主）；prims 全數 ≤3，無需 drop 配件/帽子。
- 82 號 resort_shorts pattern "denim" 不合法（僅 linen/solid/tropical）→ 改 solid 重產。
- 73 號 set_clergy simplify 後 primitive 數改變、optimize-ara-model.py assert 失敗（多 ratio 皆然）
  → 改 clerical_shirt 分件＋neck_scarf＋短鬍重產；其後與 105 號（紋理主導大小）各再降 ratio 一輪壓至 <450KB。
- 無最終失敗者；102 名全數完成，未複製舊模型，未改 src/、未 commit。

## 第四池（passenger-150 … passenger-169，2026-12-27 新增）

四模型 idea 選入 20 人（Astra／Carbon／agy／Grok 每家 5 人，選入理由見
`docs/model-ideas/SELECTION.md`），同上管線（工作目錄 `~/workspace/.ara-pool4-work`，
ara CLI 沿用第二池；seed = 15000 + index×17，asian=1）。人偶池由 150 人擴至 170 人；
metadata `src/passengers/pool4Meta.ts`（label 含原型名，canSit 全 true，比照坐姿 >70% 方向）。
每人 2 句專屬台詞（VoAI 國語 Classic／台語 Mosa，共 40 句扣 598 點，
`public/audio/voices/dedicated/`，label 綁定觸發，見 SELECTION.md 語音節）。
道具超出 Ara 參數者以服裝顏色／配件／carry 近似（蛋糕盒→parcel、提籠／琴袋→backpack、
進香毛巾→neck_scarf、防曬面罩→visor、雨衣→亮黃外套＋open_face_helmet、圍裙→apron、
木珠→bead_necklace、戲箱→briefcase），不做額外道具模型。

| index | 標籤 | 來源 | 年齡性別 | 身高m | 三角面 | KB | primitives | 檔名 |
|---|---|---|---|---|---|---|---|---|
| 150 | 買菜大姐 | Astra | 48F | 1.60 | 10,065 | 300 | 3 | `passenger-150.glb` |
| 151 | 護送蛋糕好友 | Astra | 27M | 1.74 | 9,301 | 233 | 2 | `passenger-151.glb` |
| 152 | 書展獵書人 | Astra | 36F | 1.64 | 9,674 | 337 | 3 | `passenger-152.glb` |
| 153 | 貓奴 | Astra | 33M | 1.70 | 9,531 | 347 | 3 | `passenger-153.glb` |
| 154 | 搬家電扇哥 | Astra | 32M | 1.82 | 10,054 | 275 | 3 | `passenger-154.glb` |
| 155 | 地下街練舞仔 | Carbon | 21M | 1.76 | 9,763 | 233 | 2 | `passenger-155.glb` |
| 156 | 五分埔批貨老闆娘 | Carbon | 42F | 1.67 | 9,709 | 317 | 3 | `passenger-156.glb` |
| 157 | 地下樂團貝斯手 | Carbon | 26M | 1.84 | 9,701 | 235 | 2 | `passenger-157.glb` |
| 158 | 假日花市綠手指 | Carbon | 35F | 1.74 | 9,926 | 361 | 3 | `passenger-158.glb` |
| 159 | 命理街看相師 | Carbon | 50M | 1.65 | 9,550 | 350 | 3 | `passenger-159.glb` |
| 160 | 防曬武裝大姐 | agy | 38F | 1.63 | 9,816 | 334 | 3 | `passenger-160.glb` |
| 161 | 進香團香客 | agy | 34M | 1.71 | 9,427 | 238 | 2 | `passenger-161.glb` |
| 162 | 本命應援砲姐 | agy | 25F | 1.64 | 9,325 | 293 | 3 | `passenger-162.glb` |
| 163 | 四機抓寶玩家 | agy | 39M | 1.69 | 9,576 | 317 | 3 | `passenger-163.glb` |
| 164 | 南洋新住民姊妹 | agy | 36F | 1.67 | 9,992 | 337 | 3 | `passenger-164.glb` |
| 165 | 夜市攤販阿財 | Grok | 42M | 1.64 | 9,893 | 257 | 2 | `passenger-165.glb` |
| 166 | 客家擂茶老闆娘 | Grok | 46F | 1.62 | 9,606 | 319 | 3 | `passenger-166.glb` |
| 167 | 都會原住民巴奈 | Grok | 28F | 1.75 | 10,273 | 335 | 3 | `passenger-167.glb` |
| 168 | 布袋戲師傅阿文 | Grok | 38M | 1.71 | 9,889 | 304 | 3 | `passenger-168.glb` |
| 169 | 雨天機車族小婷 | Grok | 31F | 1.71 | 9,691 | 214 | 2 | `passenger-169.glb` |

### 第四池驗證

- 20 檔齊全：全部 skins=1、animations 含 Idle、EXT_meshopt_compression（+ KHR_mesh_quantization）、
  primitives 2–3（≤5）、三角面 9,301–10,273、每檔 214–361 KB（<450KB）。
- 總大小 6,078,936 bytes = 6.08 MB；全池 170 人資產約 52 MB。
- 實際身高（原始匯出 bbox Y）1.60–1.84m。
- 分件服裝全數 `outfit:"none"`（164 南洋新住民為 female_elegantsuit01 outfit 近似奧黛）；
  未使用 face_mask、sport_socks、set_suit_tie。

### 第四池失敗/重試紀錄

- 159 命理街看相師 short_beard 使原始匯出達 65,536 面，simplify error 0.005 下限卡在
  12,749 面／474KB → 改 facialHair none（保留 wrist_beads＋aviators）重產，
  ratio 0.26 後 9,550 面／350KB。山羊鬍近似取消，辨識靠暗紫立領衫＋佛珠＋墨鏡＋台詞。
- 其餘 19 名首輪管線即達標（身高迭代 0 次，皆在目標 ±0.10m 內）；無最終失敗者。
