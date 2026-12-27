# 多模型 idea 人物選入名單（passenger-150..169）

日期：2026-12-27。來源：`astra.md`、`carbon.md`、`agy.md`、`grok.md` 共 32 個原型，
去重後選入 20 人（每家 5 人、女 10／男 10），加入 Ara 人偶池（150 → 170 人），
每人 2 句專屬台詞（VoAI 國語 Classic／台語 Mosa）綁定 label 觸發。

## 去重原則

- 同主題只留一家版本：應援歌迷（Astra 手燈歌迷／Carbon 應援迷妹／agy 應援砲姐 → 留 agy）、
  貓奴（Astra 提籠／Carbon 太空包 → 留 Astra）、植栽（Astra 植栽控／Carbon 花市綠手指 → 留 Carbon）、
  命理（agy 命理師／Carbon 命理街看相師 → 留 Carbon）、原住民青年（agy 情人袋型男／Grok 巴奈 → 留 Grok）、
  娃娃機（Astra 娃娃高手／agy 夾娃娃戰神 → 兩者皆未選，agy 名額給辨識度更高的四機抓寶）。
- 道具超出 Ara 參數者以服裝顏色／配件／carry 近似，不做額外道具模型：
  蛋糕盒→parcel、提籠→backpack、琴袋→backpack、進香袋→straw_tote＋紅 neck_scarf＋橘 baseball_cap、
  防曬面罩→visor、雨衣→亮黃 techwear_jacket＋open_face_helmet、圍裙→apron、木珠→bead_necklace、
  戲箱→briefcase、批貨袋→parcel、購物車→straw_tote、電風扇／四手機架／應援手燈→phone＋label／台詞辨識。
- 客語（四機抓寶、客家擂茶）與族語（巴奈）、越南語驚呼（南洋新住民）台詞不杜撰，
  改以國語生成；台語台詞（買菜大姐、進香香客、夜市攤販、布袋戲、命理看相師等）以 VoAI Mosa 生成。

## 選入 20 人

| index | label | 來源 | 年齡性別 | 選入理由／Ara 近似 |
|---|---|---|---|---|
| 150 | 買菜大姐 | Astra | 48F | 朝市採買在地感強；紫紅防風外套＋straw_tote 近似購物車，台語台詞 |
| 151 | 護送蛋糕好友 | Astra | 27M | 護蛋糕喜劇核心明確；奶油白襯衫＋parcel 近似蛋糕盒 |
| 152 | 書展獵書人 | Astra | 36F | 書展滿袋日常；墨綠上衣＋咖啡寬褲＋straw_tote |
| 153 | 貓奴 | Astra | 33M | 護貓反應溫馨好笑；霧藍外套＋backpack 近似提籠＋鬍渣 |
| 154 | 搬家電扇哥 | Astra | 32M | 退租搬家疲憊感獨特；瘦高＋洗舊灰 tee，電扇以台詞辨識 |
| 155 | 地下街練舞仔 | Carbon | 21M | 螢光橘衝鋒衣剪影鮮明；beret 近似毛帽＋headphones |
| 156 | 五分埔批貨老闆娘 | Carbon | 42F | 批貨圈霸氣代表；寶藍上衣＋parcel 大貨袋＋墨鏡＋丸子頭 |
| 157 | 地下樂團貝斯手 | Carbon | 26M | 高瘦＋backpack 近似琴袋、藍綠挑染，鐘擺感 |
| 158 | 假日花市綠手指 | Carbon | 35F | 花市日常；米白上衣＋綠 apron 園藝圍裙＋寬簷帽 |
| 159 | 命理街看相師 | Carbon | 50M | 地下街命理反差喜感；暗紫立領衫＋佛珠＋墨鏡＋山羊鬍，台語台詞 |
| 160 | 防曬武裝大姐 | agy | 38F | 台灣機車轉乘奇景；薄荷綠抗 UV 外套＋紫 visor |
| 161 | 進香團香客 | agy | 34M | 宮廟進香色彩穿透力最強；橘帽＋紅 neck_scarf 毛巾＋進香袋，台語台詞 |
| 162 | 本命應援砲姐 | agy | 25F | 演唱會應援代表（三家重複主題取此版）；電光紫 tee＋白短裙＋backpack 痛包 |
| 163 | 四機抓寶玩家 | agy | 39M | 四手機架剪影獨特；卡其機能衫＋深藍帽＋phone，客語台詞改國語 |
| 164 | 南洋新住民姊妹 | agy | 36F | 新住民盛裝採買；桃紅洋裝近似奧黛＋編織袋近似 straw_tote |
| 165 | 夜市攤販阿財 | Grok | 42M | 夜市收攤日常；辣椒紅 tee＋深藍 apron，台語台詞 |
| 166 | 客家擂茶老闆娘 | Grok | 46F | 客家藍衫意象；靛藍上衣＋低盤髮，客語台詞改國語 |
| 167 | 都會原住民巴奈 | Grok | 28F | 當代都會原住民身分（意象配件、不做祭典扮裝）；米白 tee＋木珠 bead_necklace，族語台詞改國語 |
| 168 | 布袋戲師傅阿文 | Grok | 38M | 傳統戲曲職人；醬紫立領衫＋briefcase 戲箱＋束髻，台語台詞 |
| 169 | 雨天機車族小婷 | Grok | 31F | 雨天通勤辨識度高；亮黃外套近似雨衣＋open_face_helmet |

## 未選入（12 人）

- Astra：手燈歌迷（與應援砲姐重複）、植栽控（與花市綠手指重複）、娃娃高手（與夾娃娃戰神重複，兩者皆讓位）。
- Carbon：太空包貓奴（與貓奴重複）、應援迷妹（與應援砲姐重複）、微醺派對咖（名額讓給命理看相師，保留台語聲線多樣性）。
- agy：夾娃娃戰神（見上）、鐵口直斷命理師（與命理街看相師重複）、都會原民青年（與巴奈重複）。
- Grok：計程車運將阿德、陣頭少年阿凱（與進香香客主題相近）、直播主妮妮（三者辨識度／聲線與已選者相近，名額有限）。

## 語音

每人 2 句、共 40 句，檔案 `public/audio/voices/dedicated/passenger-<index>-<1|2>.mp3`，
manifest 標記 `category: "dedicated"`＋`passengerIndex`＋`label`＋`sourceModel`；
`src/audio/voiceClips.ts` 由 `tools/generate-voice-clips.mjs` 從 manifest 生成
`DEDICATED_VOICE_CLIPS`（以 label 為 key）。被撞時 victim 若為專屬人物優先播專屬句，
急煞抱怨時車上有專屬人物亦優先播其專屬句，字幕同步顯示（台語附國語翻譯小字）。
