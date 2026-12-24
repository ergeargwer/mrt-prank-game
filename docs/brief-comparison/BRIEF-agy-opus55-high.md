# 派工單：P0 技術驗證原型——「惡作劇司機」捷運車廂物理原型

| 欄位 | 內容 |
|---|---|
| 階段 | P0 技術驗證（後續為 P1 樂趣驗證，不在本單範圍） |
| 執行者 | AI 執行 agent（單一 agent，全程不會有人回答問題） |
| 驗收者 | 主流程（負責 commit/push、GitHub Pages 部署觸發、iPad 實機驗收） |
| 交付形式 | 工作目錄中的原始碼與文件（**不 commit、不 push**） |
| 本單版本 | P0-v1 |

---

## 0. 讀前須知（agent 行為規則）

1. 本單是你唯一的需求來源。**禁止**以 `docs/opinion-comparison/` 的內容推翻本單；那些文件只能讀，不能改。
2. 遇到本單沒寫清楚的地方：選「符合本單精神且實作最簡單」的方案，**並記入 `docs/p0/REPORT.md` 的「假設清單」**。不要停下來等回覆。
3. 禁止為了通過驗收而修改門檻、跳過測試、把測試改成恆真，或用 mock 取代規定要用真實引擎跑的測試。做不到就如實回報「未通過」。
4. 所有可調數值集中放在 `src/config/tuning.ts`，程式其他地方不得出現寫死的遊戲數值（物理常數、門檻、分數、怒氣）。
5. 依第 9 節里程碑順序施工；每個里程碑結束時 `build`、`typecheck`、`test` 必須全綠才進入下一個。

---

## 1. 背景（已定案，不可更改）

- 遊戲概念：擠滿人的台北捷運風格車廂，玩家扮演惡作劇司機，用「加速／減速／緊急停止」三鈕控制車速，利用慣性讓站立乘客飛離原位得分；戲弄過頭乘客投訴累積怒氣，滿了就結束結算。
- 畫面：橫式（landscape）、3D、側面剖視車廂；乘客受力時切換為物理布娃娃（ragdoll），落地後爬起回到站姿。
- 技術棧：three.js + TypeScript；部署 GitHub Pages；iPad Safari 實機驗收。Capacitor 包裝為後期工作。
- 已定案決策：
  - 物理引擎 **Jolt 與 Rapier 雙測後才定案**；cannon-es、Ammo.js 已淘汰。
  - 美術方向：寫實車廂 × **微風格化**乘客（人物降半檔）。P0 不做正式美術。
  - 分級物理：畫面上 30–40 人，但同時完整 ragdoll 的「活躍上限」只有 8–20 個。
  - 最大技術難點：動畫 ↔ ragdoll 切換、爬起銜接；抓扶手以「可斷物理約束」實作。
  - 弱勢族群（長者、孕婦、兒童、身障者）不放入遊戲；零流血。
  - 進站旋律須原創、站名架空，不使用任何北捷原音、標誌、真實站名。
  - 前作教訓：靜態灰模、無骨骼動畫被評「好生硬」→ P0 乘客必須有骨骼與動態，品質以量化指標驗收。

---

## 2. P0 目標與範圍

### 2.1 P0 要回答的問題（全部要有數據）

| 編號 | 問題 | 以何回答 |
|---|---|---|
| Q1 | Jolt 與 Rapier 在 iPad Safari 上各能撐多少個同時活躍 ragdoll？ | 壓測矩陣（第 7 節）的 FPS 與物理步進耗時 |
| Q2 | 兩引擎的 ragdoll 穩定度（爆炸、穿模、NaN）如何？ | 自動化物理測試與壓測計數 |
| Q3 | 動畫 → ragdoll 切換、ragdoll → 爬起回站姿能否無跳變？ | 切換跳變量、爬起每幀位移、爬起成功率 |
| Q4 | 抓扶手可斷約束在兩引擎是否可行？ | 可斷約束測試＋斷裂次數統計 |
| Q5 | 完整遊戲迴圈（操作→飛人→計分→怒氣→結算）能在 iPad 上順跑？ | 實機完整遊玩 3 局 |

### 2.2 要做

- 一節車廂灰模＋基本材質（北捷風配色）、側面剖視固定鏡頭、窗外速度感捲動。
- 程式生成的骨骼人偶乘客（含程序化動畫）、三種站姿、分級物理、ragdoll、可斷抓握約束、爬起。
- 列車一維運動模型、三鈕操作、站點循環（停靠、上下車）。
- 計分、連鎖、三項特殊成就、怒氣、結算畫面、HUD。
- WebAudio 即時合成的佔位音效（無音檔）。
- 物理抽象層 + Jolt、Rapier 兩套實作，可用網址參數切換。
- 瀏覽器壓測模式、Node 無頭物理壓測、自動化測試、GitHub Pages 部署設定、報告文件。

### 2.3 明確不做（做了算違規）

- 正式美術、任何外部人物模型/動畫/貼圖/音檔下載；**不得呼叫 Meshy、Banana 或任何計費 API**。
- MPFB2 / Rocketbox / Mixamo 素材導入（P0 只要求骨架命名相容，見 4.4）。
- Capacitor 打包、原生 App、Steam 相關。
- 戒備系統以外的策略層（關卡、難度曲線、乘客個性 AI）、存檔、排行榜、設定選單、在地化。
- 主動式 ragdoll（馬達維持平衡的 active ragdoll）。
- 多節車廂、車廂間走動。
- 第三套物理引擎或遊戲引擎框架（Babylon.js、PlayCanvas 等）。
- 刪除落敗引擎：P0 兩套實作都要保留，定案由主流程依 iPad 數據決定。

---

## 3. 專案與技術基礎

### 3.1 初始化

- 目前目錄除 `docs/opinion-comparison/` 外應為空。若已有 `package.json` 等工程檔，沿用並不得刪除既有檔案；否則以 Vite（vanilla-ts 範本）初始化。
- Node ≥ 20。`tsconfig` 開 `strict: true`。
- 相依套件白名單（**全部鎖精確版本，不用 `^`/`~`**）：
  - 執行期：`three`、`jolt-physics`、`@dimforge/rapier3d-compat`
  - 開發期：`vite`、`typescript`、`@types/three`、`vitest`、`@vitest/coverage-v8`、`@playwright/test`、`eslint` 及其 TypeScript 外掛
  - 白名單外的套件：執行期一律禁止；開發期若必要，須在 REPORT 說明理由。
- 引擎必須用**單執行緒 WASM 版本**（GitHub Pages 無法設 COOP/COEP，不能用 SharedArrayBuffer）：Jolt 用 `jolt-physics` 的 wasm-compat 單執行緒入口，Rapier 用 `@dimforge/rapier3d-compat`。
- 兩個引擎模組必須以**動態 import** 載入，只下載被選用的那一個。

### 3.2 目錄結構（必須遵守）

```
src/
  main.ts
  config/tuning.ts        # 全部可調數值
  core/                   # 固定步長迴圈、種子亂數、事件匯流排、網址參數解析
  physics/
    PhysicsBackend.ts     # 抽象介面（唯一讓遊戲層依賴的物理型別）
    jolt/                 # 只有這裡可以 import jolt-physics
    rapier/               # 只有這裡可以 import @dimforge/rapier3d-compat
  scene/                  # 車廂建構、鏡頭、燈光、窗外捲動、LED 跑馬燈
  passengers/             # 人偶生成、骨架、站姿、分級管理、ragdoll 描述、爬起
  game/                   # 列車運動、站點、計分、成就、怒氣、遊戲狀態機
  ui/                     # HUD、開始/結算畫面（純 DOM + CSS，不用 UI 框架）
  audio/                  # WebAudio 合成
  bench/                  # 壓測腳本、指標收集、矩陣模式
tests/
  unit/  physics/  e2e/
scripts/bench-physics.ts  # Node 無頭物理壓測
docs/p0/                  # 交付文件
```

### 3.3 物理抽象層 `PhysicsBackend`

遊戲層（`game/`、`passengers/`、`scene/`）只能透過此介面操作物理。介面至少提供以下能力（名稱可微調，能力不可少）：

| 能力 | 說明 |
|---|---|
| 初始化 / 銷毀 | 非同步載入 WASM、建立世界、釋放全部資源 |
| 靜態碰撞體 | 盒、膠囊、圓柱（車廂牆、地板、天花、座椅、扶手桿、門） |
| 運動學膠囊 | 建立、每步設定目標位姿（Tier B 乘客用） |
| Ragdoll | 依描述建立 11 剛體 + 10 關節；以骨骼姿態初始化位姿與速度；讀回各部位位姿；移除 |
| 外力 | 對指定剛體施加力（用於慣性假想力） |
| 可斷抓握約束 | 將 ragdoll 某手部剛體連到世界錨點；查詢/解除 |
| 碰撞事件 | 每步回傳接觸對、接觸衝量（N·s）、相對速度 |
| 步進 | `step(dt)`，固定 1/60 s |
| 碰撞過濾 | 群組/遮罩：同一 ragdoll 相鄰部位不互撞 |
| 診斷 | 剛體數、睡眠數、單步耗時 |

- 兩套實作必須通過**同一份**物理測試（第 8.2 節），測試以參數化方式對兩引擎各跑一次。
- 以 ESLint `no-restricted-imports` 規則強制：`src/physics/jolt|rapier` 以外的檔案 import 引擎套件即 lint 失敗。

### 3.4 迴圈與決定性

- 物理固定步長 1/60 s，累加器制；每個渲染幀最多 4 個子步，超過即丟棄剩餘時間並計入 `lagFrames`。
- 所有隨機（乘客屬性、上下車）使用可設定種子的亂數（如 mulberry32），種子由網址參數 `seed` 決定，預設 42。

### 3.5 網址參數（全部要支援）

| 參數 | 值 | 預設 | 用途 |
|---|---|---|---|
| `engine` | `jolt` / `rapier` | `jolt` | 選物理引擎 |
| `standing` | 整數 0–40 | 24 | 站立乘客數 |
| `seated` | 整數 0–24 | 16 | 坐姿乘客數 |
| `active` | 整數 1–32 | 12 | 活躍 ragdoll 上限 |
| `seed` | 整數 | 42 | 亂數種子 |
| `debug` | `1` | 關 | 除錯面板、Tier 著色、碰撞體線框切換、`window.__game` 測試掛鉤 |
| `bench` | `1` / `matrix` | 關 | 單組壓測 / 矩陣壓測（第 7 節） |
| `lowgfx` | `1` | 關 | pixelRatio 1、關陰影（僅供診斷，驗收用預設畫質） |

---

## 4. 技術規格

### 4.1 座標與列車運動

- 座標：x 軸 = 車廂長軸（列車前進方向 +x），y 軸向上，z 軸 = 車廂寬向；單位公尺、公斤、秒。
- **車廂在世界中靜止**；列車加速度以假想力實作：每個物理步對每個動態剛體施加 `F = −m · a_train`（沿 x）。不得真的移動車廂。
- 列車狀態：速度 `v`（0–22.2 m/s，即 0–80 km/h）、加速度 `a`、累計里程 `s`。

| 輸入狀態 | 目標加速度 | 加速度變化率上限（jerk） |
|---|---|---|
| 按住加速 | +1.5 m/s² | 4 m/s³ |
| 按住減速 | −1.8 m/s² | 4 m/s³ |
| 無輸入（滑行） | −0.1 m/s² | 4 m/s³ |
| 緊急停止（點一下即鎖定直到 v=0） | −3.5 m/s² | 20 m/s³ |

- 加速與減速同時按住 → 減速優先。緊急停止期間忽略其他輸入；v=0 後解除鎖定。v=0 時減速/滑行加速度歸零（不倒退）。v 達上限時加速度歸零。

### 4.2 場景（車廂）

- 尺寸：內淨長 18.0 m、寬 2.9 m、地板至天花 2.1 m。
- 每側 3 扇門，門中心 x = −6、0、+6，門寬 1.3 m；門可滑開（視覺動畫 1.0 s），門板為靜態碰撞體並標記 `door`（成就判定用）。
- 座椅：沿兩側牆的長條椅，每側 12 個座位、共 24 個，座面高 0.42 m、深 0.45 m，每座位有獨立判定體積（標記 `seat`，成就判定用）。座椅為靜態碰撞體。
- 扶手：每扇門兩側各一根垂直不鏽鋼桿；兩條縱向水平吊桿（高 1.9 m）掛三角吊環，吊環間距 0.6 m。吊環 P0 為靜態視覺，但其位置作為抓握錨點。
- 鏡頭：固定透視相機，從 −z 側穿過「剖開移除的近側牆」看向車廂，iPad 橫向 4:3 與 16:9 皆完整框住車廂全長，左右留白各 ≤ 5%。近側牆不渲染但保留碰撞體。
- 材質（程序生成，不用外部貼圖）：藍色座椅（約 `#2F6DB5`）、不鏽鋼（metalness 1、roughness 0.3）、灰色地板、米白牆面；LED 跑馬燈用 CanvasTexture 自發光捲動顯示架空站名；廣告燈箱為自發光面板，只寫「廣告」佔位字樣，不得出現真實品牌。
- 窗外：區間行駛時顯示隧道（暗底＋燈條）依 `v` 捲動；距停車標記 ±60 m 內顯示月台（柱列＋亮面）同步捲動。
- 渲染固定設定：antialias 開、pixelRatio = min(devicePixelRatio, 2)、ACES tone mapping、1 盞平行光（陰影貼圖 1024²，乘客投影、車廂接收）＋1 盞半球光。
- 渲染預算（`renderer.info`）：draw calls ≤ 150、三角形 ≤ 300k（standing 32 + seated 16 情境下）。

### 4.3 站點

- 架空站名循環（不得替換為真實站名）：霧松、青嶺、雲渡、石楠、月港、楓汀、星埕、竹橋（顯示時加「站」）。
- 站距 700 m。停車標記前後 ±6 m 為停靠區。
- 在停靠區內 v=0 → 開門 5 s：下車 = 站立乘客 25%（四捨五入，隨機挑選）＋所有「投訴者」；上車補滿至 `standing` 與 `seated` 目標數。
- 上下車移動：從門口以程序化走路動畫走到目標站位/門口，每人 ≤ 3 s；上車者站位不得與其他乘客膠囊重疊。
- 越站：通過停車標記 +30 m 且本站未停靠 → 判定越站，怒氣 +15，下一站成為目標。
- 進站提示音：開門時播放 agent **自行創作**的 3 音動機（不得模仿任何既有捷運旋律）。

### 4.4 乘客（人偶與屬性）

- **程式生成的骨骼人偶**（SkinnedMesh），不使用外部模型。
- 骨架：22 根骨骼，命名與階層相容 Mixamo 標準（Hips、Spine、Spine1、Spine2、Neck、Head、左右 Shoulder/Arm/ForeArm/Hand、左右 UpLeg/Leg/Foot/ToeBase），以便後續換成 MPFB2/Rocketbox 素體只需重定向。
- 造型：微風格化比例（頭身比約 1:6.5），由圓角膠囊/橢球組成並蒙皮；每人 ≤ 3,000 三角形。
- 屬性變化（種子亂數）：身高 1.55–1.88 m、體型寬度係數 0.9–1.15、質量由 BMI 19–28 推算；性別以比例差異表現；6 組服裝配色；配件三選零到二（後背包盒、帽子、口罩）以骨骼附掛幾何表示。**不得生成長者、孕婦、兒童、身障者造型。**
- 骨骼動態（不得出現完全靜止的站立乘客）：
  - 呼吸/重心微擺：週期 3–5 s，各人相位隨機。
  - Tier B 受列車加速度時程序化傾身：傾角 = clamp(k·a, ±15°)，含 0.2 s 延遲的彈簧阻尼回正。
- 三種站姿（站立乘客隨機分配，比例 40% 抓扶手／30% 玩手機／30% 放空）：

| 站姿 | 觸發門檻（未戒備） | 觸發門檻（戒備中） | 反應時間 t_r | 姿態 |
|---|---|---|---|---|
| 抓扶手 | 2.5 m/s² | 4.0 m/s² | 0.2 s | 單手握最近錨點（≤ 0.8 m；找不到則改放空） |
| 放空 | 1.4 m/s² | 2.2 m/s² | 0.5 s | 雙手自然下垂 |
| 玩手機 | 1.1 m/s² | 1.8 m/s² | 0.9 s | 雙手持手機於胸前、低頭 |

- **戒備（P0 簡化版）**：|a| ≥ 0.5 m/s² 且同方向持續 ≥ t_r → 進入戒備（記錄方向）；a 方向反轉立刻解除；|a| < 0.3 m/s² 持續 1.5 s 解除。
- 觸發條件：|a_train| ≥ 當前門檻，或被 ragdoll 撞擊且單次接觸衝量 ≥ 30 N·s（連鎖觸發）。
- 坐姿乘客：運動學、**物理免疫**（不觸發 ragdoll），但作為碰撞體存在。

### 4.5 分級物理

| 級別 | 內容 | 數量 |
|---|---|---|
| Tier A | 完整 ragdoll（11 剛體 + 10 關節） | ≤ `active` |
| Tier B | 骨骼動畫 + 1 個運動學膠囊 | 其餘站立乘客 |
| Tier S | 坐姿，運動學膠囊，免疫 | `seated` |

- Ragdoll 結構：骨盆、下脊椎、胸、頭、左右上臂、左右前臂、左右大腿、左右小腿（手掌、腳掌併入前臂、小腿）。肩、髖、腰、頸用錐形扭轉關節；肘、膝用單軸鉸鏈並限制角度。質量比例：頭 8%、軀幹三段合計 50%、上臂各 3%、前臂各 2.5%、大腿各 10%、小腿各 5.5%（合計 100%）。
- 碰撞：同一 ragdoll 相鄰部位不互撞；ragdoll 對 ragdoll、ragdoll 對靜態/運動學皆碰撞；Tier B 之間無物理碰撞（由站位邏輯避免重疊）。
- 名額已滿時的觸發：該乘客不轉 ragdoll，改做程序化踉蹌（傾身 25°＋向受力方向滑步 0.3 m，0.8 s），不計分不加怒氣，計入 `slotDenied`。**不得強制回收正在飛行或躺地的 ragdoll。**
- 允許剛體睡眠。

### 4.6 動畫 ↔ ragdoll 切換與爬起（P0 核心驗證項）

1. **動畫 → ragdoll**：以切換當幀骨骼世界位姿初始化各剛體；線速度/角速度由前 2 幀骨骼位姿差分求得，再加上當幀假想力造成的速度。量測：切換幀各部位位置跳變最大值 `switchJumpMaxCm`。
2. **抓扶手乘客**：觸發後轉 ragdoll，手部剛體以可斷約束連到錨點（擺盪）。斷裂判定兩引擎**統一公式**：`F = m_passenger · |a_train| + Σ(本步手臂鏈接觸衝量)/dt`，`F ≥ F_break` 即解除；`F_break = m · 3.2 m/s² · s`，s 為每人 0.85–1.15 的種子亂數。擺盪中若 |a| < 0.3 m/s² 持續 1.5 s 且未斷，直接以第 3 步方式回到抓握站姿。另須在報告註明各引擎是否有原生「約束力讀取」API。
3. **靜止判定**：所有部位線速度 < 0.15 m/s 持續 0.8 s → `settled`，此時結算分數；躺地停留 1.0 s 後開始爬起。觸發後 8 s 仍未 settled → 強制 settled（計入 `forcedSettle`）。
4. **爬起**（無外部動畫，程序化三段）：
   - 翻正 0.3 s：依骨盆朝向判斷仰/俯臥，混合到對應的手寫關鍵姿勢；
   - 跪撐 0.4 s：手寫骨骼旋轉的跪姿關鍵姿勢；
   - 站起 0.5 s：混合回原站姿。
   - 總長 1.0–1.6 s。目標站位 = 骨盆水平投影最近、不與他人/座椅重疊的可站點，修正距離 ≤ 0.5 m 且在爬起過程中漸進完成。
   - 量測：爬起期間骨盆每幀位移最大值 `getupPelvisMaxStepCm`、腳部低於地板深度、成功率。
   - 爬起完成回 Tier B，保持原站姿類型（抓扶手者重新找錨點）、位置為新站位（不走回原位）。
5. **飛進空座**：settled 時骨盆位於空座位判定體積內 → 該乘客轉為坐姿乘客（Tier S），不爬起。

### 4.7 操作

- 螢幕按鈕（右下，橫向）：加速、減速（按住生效）、緊急停止（紅色，點一下）。每顆 ≥ 88×88 CSS px，間距 ≥ 16 px，使用 Pointer Events，支援多點觸控。
- 鍵盤：W/↑ 加速、S/↓ 減速、Space 緊急停止。
- 頁面：`touch-action: none`、禁止雙擊縮放/捲動/文字選取/長按選單；直向時顯示「請將裝置橫置」遮罩並暫停。
- 開始畫面：標題、「開始」按鈕（同時解鎖 AudioContext）、目前引擎名稱。

### 4.8 計分與成就

- 基礎分：每次倒地事件於 settled 時結算，`floor(100 × d)`，d = 觸發時與 settled 時骨盆水平位移（m）。
- 連鎖：被 ragdoll 撞擊觸發者的連鎖深度 = 撞擊者深度 + 1（列車加速度直接觸發者深度 0）；倍率 = min(2^深度, 8)。
- 抓扶手：約束斷裂額外 +200；擺盪未斷 +50。
- 成就（每次事件各自判定，可重複獲得）：

| 成就 | 條件 | 加分 |
|---|---|---|
| 飛進空座 | settled 時骨盆在空座位體積內 | +500 |
| 撞門 | 任一 ragdoll 部位撞擊 `door` 碰撞體，相對速度 ≥ 3 m/s（每次倒地事件最多算 1 次） | +300 |
| 整排骨牌 | 同一連鎖樹在 4 s 內累計 ≥ 5 人倒地 | +1000 |

- 得分時在乘客頭頂顯示浮動數字（含倍率、成就名），1.2 s 淡出。

### 4.9 怒氣

- 全域怒氣 0–100，初始 0。

| 事件 | 怒氣 |
|---|---|
| 乘客倒地（放空/手機倒地、抓扶手斷裂） | +3 |
| 抓扶手擺盪未斷 | +1 |
| 使用緊急停止 | +8 |
| 個人被戲弄累計 3 次 → 投訴（下站強制下車） | +10 |
| 越站 | +15 |
| 平穩行駛（\|a\| ≤ 0.3 m/s² 且無活躍 ragdoll） | −0.4 /s |

- 怒氣 ≥ 100 → 遊戲結束：鎖輸入、列車 2 s 內平滑減速至 0、顯示結算畫面。
- 結算畫面：總分、最大連鎖倍率、倒地人次、各成就次數、遊玩時間、「再玩一次」（不重新載入頁面即可重開，且重開後物理世界與記憶體需完整重建/釋放）。

### 4.10 HUD

| 位置 | 內容 |
|---|---|
| 左上 | 分數、本局最大連鎖倍率 |
| 中上 | 速度（km/h，大字）、下一站站名、距停車標記距離（m），進入停靠區時變色 |
| 右上 | 怒氣條（< 50 綠、50–79 黃、≥ 80 紅） |
| 右下 | 三顆操作鈕 |
| 左下 | 靜音鈕 |
| 右下角極小字 | 版本字串：`package.json` 版本 + 建置時間 + commit 短雜湊（建置環境有 `GITHUB_SHA` 時） |
| `debug=1` | FPS、幀時間、物理 ms、Tier A 數/上限、slotDenied、引擎名；Tier A 紅、Tier B 綠著色；碰撞體線框切換鈕 |

### 4.11 音效（WebAudio 即時合成，不得有任何音檔）

- 馬達聲：音高 200–900 Hz 對應速度、音量隨 |a| 增大。
- 碰撞悶響：依接觸衝量決定音量，同時最多 6 個發聲。
- 緊急煞車：濾波雜訊尖嘯，持續至停車。
- 開門提示：自創 3 音動機。
- 靜音鈕立即生效。

---

## 5. 部署

- Vite `base: './'`；`dist/` 可直接由 GitHub Pages 以子路徑提供。
- 新增 `.github/workflows/deploy-pages.yml`：push 到 `main` 時 `npm ci → npm run build → 部署 Pages`（使用官方 `actions/upload-pages-artifact` 與 `actions/deploy-pages`），建置時注入 `GITHUB_SHA`。
- agent 只需以 `npm run preview` 本機驗證；**不得 push、不得自行操作 GitHub 設定**。需主流程手動做的設定（如 Pages 來源設為 GitHub Actions）寫入 `docs/p0/IPAD-TEST.md`。
- `dist/` 總大小 ≤ 12 MB；單一引擎情境下首次載入傳輸量 ≤ 8 MB。

---

## 6. npm scripts（名稱固定）

| 指令 | 內容 |
|---|---|
| `dev` / `build` / `preview` | Vite 標準 |
| `typecheck` | `tsc --noEmit` |
| `lint` | ESLint，0 error 0 warning |
| `test` | Vitest：unit + physics（Node 中真實載入兩引擎 WASM） |
| `test:coverage` | 同上並輸出覆蓋率 |
| `test:e2e` | Playwright（Chromium）對 `preview` 跑 |
| `bench:physics` | Node 無頭物理壓測，輸出 `bench-results/physics-node.json` 與 `.md` 表格 |
| `bench:browser` | Playwright 開啟 `?bench=1` 跑兩引擎各一組（standing 24 / active 12），輸出 `bench-results/browser-desktop.json` |

---

## 7. 壓測規格

### 7.1 標準壓測腳本（瀏覽器與 Node 共用同一份腳本定義）

- 種子 42；暖機 3 s 不計；正式量測 60 s。
- 停用怒氣（不會結束）與站點（全程隧道）。
- 操作序列循環：滑行 2 s → 加速 8 s → 緊急停止至 v=0 → 滑行 4 s → 加速 6 s → 減速 2 s → 加速 2 s → 緊急停止至 v=0 → 滑行 5 s → 重複至 60 s。

### 7.2 指標（JSON 欄位名固定）

`engine, standing, seated, activeCap, seed, durationSec, userAgent, devicePixelRatio, canvasW, canvasH, buildVersion, fpsAvg, fps1Low, frameMsP50, frameMsP95, frameMsP99, frameMsMax, physicsMsAvg, physicsMsP95, physicsMsMax, lagFrames, activePeak, triggers, slotDenied, gripBreaks, getupStarted, getupSuccess, getupSuccessRate, forcedSettle, explosions, nanCount, penetrationCount, switchJumpMaxCm, getupPelvisMaxStepCm, footBelowFloorMaxCm, drawCalls, triangles`

- `explosions`：任一剛體線速度 > 25 m/s，或位置超出車廂內部 AABB 外擴 0.5 m，或關節兩端分離 > 5 cm 的事件次數。
- `penetrationCount`：settled 時任一 ragdoll 部位中心位於靜態碰撞體內部的次數。
- `fps1Low`：最慢 1% 幀的平均 FPS。

### 7.3 矩陣模式 `?bench=matrix`（供主流程在 iPad 一鍵跑完）

- 依序執行 9 組：`engine ∈ {jolt, rapier}` × `active ∈ {8, 12, 16, 20}`（standing 24、seated 16），加 1 組壓力組（engine = jolt、standing 32、seated 16、active 20）。執行順序即上述順序。
- 每組之間**重新載入頁面**（結果暫存 localStorage），避免記憶體殘留影響。總時長約 10 分鐘。
- 結束顯示彙總表＋「複製 JSON」與「下載 JSON」按鈕；同時寫入 `window.__benchResult`。

### 7.4 Node 無頭物理壓測 `bench:physics`

- 不渲染、不蒙皮，Tier B 以運動學膠囊代替；兩引擎 × `active ∈ {8, 12, 16, 20, 24}`，各 3,600 步，量測每步耗時 avg/p95/max 與 explosions/nanCount。

---

## 8. 驗收標準

### 8.1 A 類：agent 自行驗證（全部必須通過才可回報完成）

| 編號 | 項目 | 通過條件 |
|---|---|---|
| A1 | 建置 | `npm ci && npm run build` exit 0 |
| A2 | 型別與風格 | `npm run typecheck`、`npm run lint` 皆 0 error、0 warning |
| A3 | 單元/物理測試 | `npm test` 全通過；8.2 列出的測試全部存在且以兩引擎參數化執行 |
| A4 | 覆蓋率 | `src/game/**` 行覆蓋率 ≥ 80% |
| A5 | E2E | `npm run test:e2e` 全通過（內容見 8.2） |
| A6 | 引擎隔離 | lint 規則生效：在 `src/game/` 故意 import 引擎會失敗（以測試或 lint 測試檔證明） |
| A7 | Node 物理壓測 | 兩引擎全部組別 `explosions = 0`、`nanCount = 0`；至少一個引擎在 active 20 時 `physicsMsP95 ≤ 4 ms` |
| A8 | 桌機瀏覽器品質指標（兩引擎皆須達成；固定步長故與 FPS 無關） | `switchJumpMaxCm ≤ 2`、`getupPelvisMaxStepCm ≤ 5`、`footBelowFloorMaxCm ≤ 2`、`getupSuccessRate ≥ 0.95`、`forcedSettle ≤ 5% × triggers`、`penetrationCount = 0`、`explosions = 0` |
| A9 | 體積 | `dist/` ≤ 12 MB；單引擎首次載入傳輸量 ≤ 8 MB（Playwright 量測） |
| A10 | 視覺證據 | `docs/p0/screens/` 內兩引擎各 4 張截圖：站立待機、緊急停止飛行中、多人倒地、爬起中途；兩引擎各 1 支 20 s 遊玩錄影（Playwright webm） |
| A11 | 文件 | 第 10 節列出的文件全部存在且欄位完整 |
| A12 | 禁區未動 | `git status --porcelain docs/opinion-comparison/` 輸出為空（若非 git 倉庫，以施工前後檔案雜湊比對證明） |
| A13 | 素材合規 | 倉庫內無外部下載的模型/貼圖/音檔；無真實站名、北捷標誌、真實品牌 |

### 8.2 必備測試清單

- **unit**：列車加速度與 jerk 限制、緊急停止鎖定與解除；站姿門檻與戒備進入/方向反轉解除；基礎分計算；連鎖深度與倍率上限 8；三項成就判定（含邊界值）；怒氣各事件與衰減；投訴累計 3 次；越站判定；停靠區判定；遊戲結束觸發；名額已滿轉踉蹌；種子亂數可重現（同種子產生相同乘客清單）。
- **physics（兩引擎各跑）**：單一 ragdoll 自 1.5 m 落地 10 s：無 NaN、不出界、5 s 內 settled；可斷約束：施力 0.9×F_break 不斷、1.1×F_break 必斷；24 站立＋16 坐姿、active 20 執行緊急停止 600 步：explosions = 0；銷毀世界後重建 10 次無錯誤。
- **e2e**：兩引擎各自載入無 console error；按住加速 2 s 後速度 > 0；緊急停止後最終 v = 0；透過 `window.__game`（僅 debug）把怒氣設為 99 再觸發一次倒地 → 出現結算畫面 → 「再玩一次」重開成功；`?bench=1` 跑完且 JSON 含 7.2 全部欄位。

### 8.3 B 類：主流程 iPad 實機驗收（agent 須提供可直接照做的程序）

| 編號 | 項目 | 通過條件 |
|---|---|---|
| B1 | 載入 | Pages 網址冷啟動（清快取、Wi-Fi）至首幀 ≤ 6 s |
| B2 | 矩陣穩定 | `?bench=matrix` 9 組跑完，期間無當機、無分頁被系統重載 |
| B3 | 效能 | 至少一個引擎在 standing 24 / seated 16 / active 12：`fpsAvg ≥ 55`、`fps1Low ≥ 45`、`physicsMsP95 ≤ 6` |
| B4 | 品質 | 同 A8 全部指標於 iPad 上成立 |
| B5 | 觸控 | 連續遊玩 3 分鐘：三鈕多點觸控正常，無頁面縮放、捲動、文字選取、長按選單 |
| B6 | 音效 | 點「開始」後有聲；靜音鈕有效 |
| B7 | 完整迴圈 | 連續 3 局「遊玩 → 怒氣滿 → 結算 → 再玩一次」不重新載入頁面、無錯誤 |

### 8.4 判定與停損

- **P0 通過** = A 類全部 + B 類全部。
- **引擎建議規則**（依序比較，前一條分出勝負即停）：
  1. iPad 上同時滿足 B3 門檻的最大 `active` 值較高者（差距 ≤ 2 視為平手）；
  2. A8/B4 穩定性指標較佳者（explosions、forcedSettle、penetrationCount）；
  3. 可斷約束是否有原生約束力 API；
  4. 首次載入傳輸量較小者；
  5. API 易用性（agent 主觀，須附具體理由）。
  agent 依桌機數據先寫初步建議，iPad 欄位留「待填」；最終定案由主流程決定。
- **停損**：兩引擎在 iPad 上達 B3 門檻的最大 active 皆 < 8 → P0 判定失敗，暫停 P1，回報開發者重新評估分級物理；介於 8–11 → 有條件通過，須在報告列出最佳化方案。

---

## 9. 里程碑（依序；每個結束時 build/typecheck/test 全綠）

| 里程碑 | 內容 | 完成判準 |
|---|---|---|
| M1 骨架 | 專案初始化、目錄、lint 規則、`PhysicsBackend` 介面、固定步長迴圈、車廂場景、鏡頭、網址參數 | 頁面顯示車廂；兩引擎皆可初始化並步進空世界 |
| M2 Ragdoll | 兩引擎 ragdoll、碰撞過濾、可斷約束、Node 物理測試、`bench:physics` | 8.2 physics 測試全過；A7 成立 |
| M3 人偶與切換 | 骨骼人偶、站姿、程序化動態、分級管理、動畫↔ragdoll 切換、爬起 | 品質指標可被量測並達 A8 |
| M4 玩法 | 列車運動、操作、站點、計分、成就、怒氣、HUD、結算、音效 | 8.2 unit 與 e2e 全過 |
| M5 壓測與交付 | 瀏覽器壓測/矩陣模式、截圖錄影、部署 workflow、全部文件 | A1–A13 全部通過 |

若某一引擎在 M2 無法實作某項能力：不得以其他引擎或其他函式庫替代，記錄「該引擎此項不可行」與嘗試過的方法，另一引擎照常推進，並在報告中標示為該引擎的落敗理由。

---

## 10. 交付物

| 路徑 | 內容 |
|---|---|
| 原始碼 | 依 3.2 結構 |
| `README.md` | 安裝、指令、網址參數表 |
| `docs/p0/REPORT.md` | 完成回報全文（格式見第 12 節） |
| `docs/p0/ENGINE-COMPARISON.md` | 兩引擎對照：Node 壓測表、桌機瀏覽器壓測表、iPad 欄位（待填）、8.4 規則逐條比較、初步建議 |
| `docs/p0/IPAD-TEST.md` | 主流程 iPad 驗收步驟：Pages 設定、要開的網址清單、B1–B7 逐項操作與記錄表格（含 iPad 型號、iPadOS 版本欄位） |
| `docs/p0/TUNING.md` | `tuning.ts` 每個參數的意義、單位、預設值 |
| `docs/p0/screens/` | A10 截圖與錄影 |
| `bench-results/` | `physics-node.json/.md`、`browser-desktop.json` |
| `THIRD_PARTY.md` | 執行期相依套件名稱、版本、授權 |
| `.github/workflows/deploy-pages.yml` | 部署 workflow |

---

## 11. 邊界與禁區

1. `docs/opinion-comparison/`：**不可新增、修改、刪除、移動、重新格式化**任何檔案。
2. 不得執行 `git commit`、`git push`、`git tag`、`git reset`、`git checkout -- <檔案>`、`git stash`、`git clean`，不得建立/切換分支、不得改 git 設定；commit/push 由主流程負責。
3. 不得呼叫任何付費或需金鑰的服務（Meshy、Banana、雲端 TTS 等），不得下載 npm 以外的外部素材。
4. 不得使用北捷原音、旋律仿作、標誌、真實站名、真實品牌或廣告。
5. 不得有流血、斷肢、受傷特效；不得生成弱勢族群造型。
6. 不得引入白名單外的執行期相依、cannon-es、Ammo.js 或其他物理/遊戲引擎。
7. 不得修改本單規定的門檻值；若認為門檻不合理，照做並在報告「建議」段落提出。
8. 不得刪除施工前已存在的任何檔案。
9. 不得在工作目錄外寫入檔案（Playwright 瀏覽器快取等工具預設位置除外）。

---

## 12. 完成回報格式

完成時（或因停損/阻塞中止時）將以下內容寫入 `docs/p0/REPORT.md`，並在最終訊息中原樣輸出同一內容：

```markdown
## P0 完成回報
- 狀態：全部通過 / 部分通過 / 中止（擇一）
- 完成里程碑：M1–M5 各自 ✅/❌

### A 類驗收
| 編號 | 結果 | 證據（指令輸出摘要、檔案路徑、數值） |
|---|---|---|
| A1 | ✅/❌ | … |
（A1–A13 逐項列出，不得省略）

### 壓測摘要
- Node 物理壓測表（兩引擎 × active 8/12/16/20/24：physicsMsAvg / P95 / explosions）
- 桌機瀏覽器壓測（兩引擎：fpsAvg、fps1Low、physicsMsP95、A8 品質指標）
- 測試環境：CPU、OS、瀏覽器版本、是否軟體渲染

### 引擎初步建議
- 建議：Jolt / Rapier / 尚無法判斷
- 依 8.4 規則逐條結果
- 各引擎可斷約束實作方式、原生約束力 API 有無

### 假設清單
- （每條：本單未明確之處 → 採用的做法 → 理由）

### 已知問題與風險
- （每條：現象、重現步驟、影響、建議處理）

### 建議（含對門檻的意見，非必填）

### 檔案變更清單
- 新增 / 修改的檔案路徑（確認未觸及 docs/opinion-comparison/）

### 主流程待辦
1. commit/push 至 main 並確認 Pages 來源為 GitHub Actions
2. 依 docs/p0/IPAD-TEST.md 執行 B1–B7
3. 將 iPad 矩陣 JSON 填回 ENGINE-COMPARISON.md 並依 8.4 定案引擎
```
