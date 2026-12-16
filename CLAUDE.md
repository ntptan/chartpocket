# ChartPocket — เว็บแอปดูกราฟเทรดบนมือถือ (PWA)

## อ่านก่อนเริ่มงานทุกครั้ง
- spec ทั้งหมดอยู่ใน `TRADING_CHART_APP_SPEC.md` — อ่านให้ครบก่อนเขียนโค้ด
- ทำทีละ Phase ตามหัวข้อ 8 ของ spec ห้ามข้าม Phase
- จบแต่ละ Phase: `npm run build` ผ่าน, ไม่มี TypeScript error, ทดสอบที่ viewport 390×844
- จบแล้วติ๊ก Phase ในรายการด้านล่าง และสรุปสิ่งที่ต้องทดสอบบนมือถือจริง
- ผู้ใช้อนุญาตถาวร: งานเสร็จ (build + test ผ่าน) แล้ว push เข้า `main` ได้เลย (fast-forward) เพื่อให้ GitHub Pages deploy และแอปบนมือถืออัปเดต — ไม่ต้องถามทุกครั้ง แล้วเช็กว่า workflow Deploy ผ่าน

## กฎสำคัญ
- Tech stack ตาม spec หัวข้อ 2 (Vite + React 18 + TS + Tailwind + lightweight-charts v5 + Zustand) — ห้ามเปลี่ยนโดยไม่ถาม
- ห้ามใช้ชื่อ / โลโก้ / สี brand ของ TradingView และห้ามปิด `attributionLogo` ของ lightweight-charts
- Mobile-first: touch target ≥ 44px, เมนูเป็น bottom sheet, `100dvh`, safe-area
- Binance base URL ต้องตั้งค่าได้ — ใช้ `data-api.binance.vision` เป็นค่าเริ่มต้น / สำรอง
  (`api.binance.com` บล็อก IP สหรัฐฯ ซึ่งรวมถึงเครื่อง cloud และ Supabase Edge Function บางภูมิภาค)
- ห้าม commit `.env`, service_role key, VAPID private key — ใช้ Supabase Secrets
- Supabase ของโปรเจกต์นี้แยกจาก ET Works — project `chartpocket` ref `pehbhgfgqscpthyquide` (eu-west-1). ตั้งค่าแล้ว 2026-12-15: init + cron migration, Auth URL, secrets VAPID_*/CRON_SECRET, Vault project_url/cron_secret, deploy check-alerts + us-data (verify_jwt=false ทั้งคู่). ไม่ได้ตั้ง ALPACA_* — check-alerts ใช้ราคา Yahoo แทนเมื่อไม่มี · URL/anon/VAPID public เป็นค่า default ใน deploy.yml
- ราคาหุ้น US: ไม่มี key → Edge Function `us-data` (Yahoo, `_shared/yahoo.ts` เขียนเอง ไม่ใช่ไฟล์ sync) ผ่าน `src/lib/data/usFree.ts` (poll 15 วิตอนตลาดเปิด) · มี Alpaca key → Alpaca เรียลไทม์ (`providerFor`/`usProvider()` ใน providers.ts เลือกให้) · แอปไม่เชื่อมกับโบรก — พอร์ตคำนวณจากรายการซื้อขายที่ผู้ใช้บันทึกเอง (spec 4.7)
- logic คำนวณพอร์ต (`src/lib/portfolio/`) และตรวจ alert (`src/lib/alerts/`) เป็น pure function + เขียน test ก่อน implement
- ทุกตาราง Supabase เปิด RLS `user_id = auth.uid()`, เปลี่ยน schema ผ่านไฟล์ migration ใหม่เท่านั้น
- Alpaca key ผู้ใช้กรอกใน Settings เก็บ localStorage เท่านั้น ห้ามอยู่ใน repo หรือ bundle

## หมายเหตุการ implement
- indicators อยู่ใน `src/lib/indicators/index.ts` ไฟล์เดียว (ไม่แยกไฟล์ตาม spec หัวข้อ 6)
- logic ที่ใช้ทั้งแอปและ Edge Function: `src/lib/{alerts,portfolio,indicators}` + `src/lib/data/marketClock.ts` → `npm run sync-shared` คัดลอกไป `supabase/functions/_shared` (อย่าแก้ไฟล์ใน _shared ตรงๆ)
- Zustand v5: selector ห้ามคืน array/object ใหม่ทุกครั้ง (เช่น `.filter()` ใน selector) → loop ไม่รู้จบ ให้เลือก state ดิบแล้วใช้ `useMemo`
- Tailwind v4: class ที่ใช้กับ `@apply` ต้องประกาศด้วย `@utility`
- ทดสอบ UI: Playwright ที่ 390×844 โดย mock Binance REST + WebSocket และ route `functions/v1/us-data` (เครื่อง cloud ต่อ Binance/Alpaca/Yahoo/supabase.co ตรงไม่ได้ — build ด้วย `VITE_SUPABASE_URL=...` ไม่งั้น usFree ไม่เรียก) · ทดสอบ Edge Function จริงผ่าน Management API: `select net.http_get(url)` แล้วอ่าน `net._http_response`
- deploy Edge Function: Management API `functions/deploy?slug=…` แนบไฟล์ index.ts + ไฟล์ใน _shared ที่ import (us-data ใช้ yahoo.ts; check-alerts ใช้ alerts/portfolio/indicators/marketClock/dca/yahoo)
- iPhone (แอปบนหน้าจอโฮม): `#root` ต้องสูงกว่าจอ (`min-height: calc(100lvh + safe-area + 1px)`) ไม่งั้น WebKit วาง fixed nav ลอยเหลือแถบว่างด้านล่าง · ห้ามคำนวณจากขนาดจอเครื่องใดเครื่องหนึ่ง
- sheet ไม่ autofocus ช่องพิมพ์ (`SymbolPicker` autoFocus=false) — ผู้ใช้ไม่อยากให้คีย์บอร์ดเด้งตอนเปิดหน้า
- Supabase migration ใหม่ต้องเป็นไฟล์ใหม่ใน `supabase/migrations/` และรันซ้ำได้
- เลื่อนกราฟขึ้นลง: lightweight-charts เลื่อนราคาได้เฉพาะตอน autoScale ปิด → ChartView จับการลากแนวตั้งครั้งแรก (pane หลัก, ไม่ใช่แกนราคา) ปิด autoScale แล้ว `setVisibleRange` เอง, ครั้งต่อไปให้ library ทำ (`vertTouchDrag: true`) · ปุ่ม "พอดีจอ" + แตะสองครั้ง = autoScale กลับ · เปลี่ยนหุ้น/timeframe = พอดีจอ
- อัปเดตแอป (UpdateBanner.tsx): iPhone เปิดแอปจากหน้าจอโฮมแบบ resume ไม่ reload → เช็ก `reg.update()` ทุกครั้งที่ visibilitychange/focus/online (เว้น 30 วิ) · `checkForUpdate(manual)` ใช้ในตั้งค่า → แอป "ตรวจหาเวอร์ชันใหม่" · `__BUILD_TIME__` บอกว่าเครื่องรัน build ไหน · bump `version` ใน package.json ตามรอบ v1.x

## Phase
- [x] Phase 1 — Chart พื้นฐาน
- [x] Phase 2 — Indicators
- [x] Phase 3 — Watchlist + Search + Persist
- [x] Phase 3.5 — หุ้น US (Alpaca)
- [x] Phase 4 — Drawing Tools + In-app Alerts (price / hline)
- [x] Phase 4.5 — Portfolio (บันทึกซื้อขาย รอบแรก) + alert จากทุนเฉลี่ย
- [x] Phase 5 — PWA + Supabase Sync + Deploy
- [x] Phase 6 — Background Push Alerts
- [x] Phase 6.5 — Portfolio + Alerts รอบถัดไป (split, ปันผล, เงินบาท, CSV, alert indicator/trailing)
- [x] v1.1 — ออกแบบใหม่ + ภาษาไทย: เมนูล่าง 5 หมวด ตลาด / กราฟ / พอร์ต / แจ้งเตือน / ตั้งค่า (`uiStore.tab`, `goTab`, `showChart`; `open('portfolio'|'alerts'|'settings', arg)` สลับหมวดแล้วส่ง `sheetArg`) · หน้าเป็น `Page` (layout/Page.tsx) วางทับกราฟ กราฟ mount ค้างไว้ · sheet บนกราฟ: search / indicators / draw / chartType
  - ธีม ink + brass: สีอยู่ใน `styles/index.css` (`--accent` ปุ่มหลัก, `--accent-ink` ตัวอักษรสี brass, `--on-accent`) · ฟอนต์ IBM Plex Sans Thai (@fontsource, precache woff2)
  - ตลาด (markets/MarketsPage.tsx): การ์ดพอร์ต + แถบสัดส่วน, หมวด ทั้งหมด/ที่ถืออยู่/หุ้น US/คริปโต, sparkline 48 ชม. (`useSparkline`, cache 10 นาที), แก้ไข/ลากเรียงรายการติดตาม
  - กราฟ: แถวเครื่องมือในหัว (อินดิเคเตอร์ / วาดเส้น / ตั้งเตือน / บันทึกซื้อขาย), ☆ เพิ่มรายการติดตาม
  - พอร์ต (portfolio/PortfolioSheet.tsx → `PortfolioPage`): สลับ $/฿ + ซ่อนตัวเลข (`displayCcy`, `hideAmounts` ใน settings, `useMoney()`), ปุ่มลัด ซื้อ/ขาย/ปันผล/หุ้นที่มีอยู่, จัดกลุ่มตามหมวด + เรียงได้, รายละเอียดหุ้น: ขายทั้งหมด, เตือนจุดขาย 1 แตะ (+10/20/30%, −5/10/15% จากทุน), คำนวณถัวเฉลี่ย (`lib/portfolio/calc.ts`), ประวัติแยกเดือน · ฟอร์มขาย: ปุ่ม 25/50/75/ทั้งหมด + ประมาณกำไรขาดทุน
  - แจ้งเตือน: แม่แบบเริ่มต้น 4 แบบ, จัดกลุ่มตามหุ้น · ข้อความแจ้งเตือน (shared alerts lib → push) เป็นภาษาไทย ต้อง deploy check-alerts ใหม่เมื่อแก้
- [x] v1.2 — พอร์ตเป็นหน้าแรก + กราฟการเติบโต + DCA: เมนูล่าง พอร์ต / ตลาด / กราฟ / แจ้งเตือน / ตั้งค่า (default tab `portfolio`, ตลาดไม่มีการ์ดพอร์ตแล้ว)
  - กราฟพอร์ต (portfolio/Growth.tsx): `PortfolioGrowth` ภาพรวม (มูลค่า vs เงินที่ลง) / รายตัว (% ต่อหุ้น), ช่วง 1ด–ทั้งหมด, สวิตช์คาดการณ์ DCA 12 เดือน · `SymbolGrowth` ในรายละเอียดหุ้น · ข้อมูลจาก `usePortfolioHistory()` (lib/hooks) → `buildHistory()` (lib/portfolio/history.ts, ราคาปิดรายวัน cache 30 นาที) · กราฟ SVG เอง `common/GrowthChart.tsx`
  - DCA (portfolio/Dca.tsx, store/dcaStore.ts `cp-dca`, lib/dca → sync เข้า _shared/dca.ts): แผน = หุ้น, ครั้งละ ฿/$, ทุกเดือน (วันที่ 1–28/สิ้นเดือน) หรือทุกสัปดาห์, เวลาเตือน, % คาดการณ์ (มีปุ่ม "ตามอดีต" จาก CAGR) · แถว "ถึงรอบ" บนหน้าพอร์ต → TradeForm (`budget` คำนวณจำนวนจากเงิน, แท็ก `DCA` + `dca:<id>`, `onSaved` → markDone) · คาดการณ์ 1/3/5/10 ปี แบบระวัง/คาด/ดี (±4%/ปี)
  - ตาราง `dca_plans` (migration 20261216100000 รันแล้ว) · check-alerts `remindDca()` ส่ง push ตาม timezone ของผู้ใช้ กันซ้ำด้วย `last_reminded_on` · ถึงวันแล้วยังไม่ซื้อ = เตือนซ้ำวันละครั้งจนกว่าจะซื้อ/ข้าม (`shouldRemind` ใช้ `pendingRound`) · ซื้อหุ้นตัวนั้นเอง (trade buy วันที่ ≥ รอบ) นับว่าทำรอบแล้ว ทั้งในแอป (`useAutoDcaDone`) และเซิร์ฟเวอร์ · แตะแจ้งเตือน → `#dca=<id>` / `OPEN_DCA`
  - BottomSheet render ผ่าน portal ที่ body (ไม่ให้เมนูล่างบังปุ่มท้าย sheet)
- [x] v1.3 — ตั้งค่าแบ่งกลุ่ม (การแจ้งเตือน / พอร์ต / กราฟและหน้าตา / ข้อมูลราคา / ข้อมูลของฉัน (CSV) / แอป) · พอร์ตแท็บ ถืออยู่/DCA/ประวัติ/สรุป · หน้าแจ้งเตือนมี `DcaReminderList`
- [x] v1.4 — หุ้น US ไม่ต้องใช้ key: `US_POPULAR` (lib/data/usPopular.ts) + ค้นจาก Yahoo, ราคา/กราฟ/พอร์ต/แจ้งเตือนผ่าน `us-data` · Alpaca เป็นตัวเลือก "เรียลไทม์" ในตั้งค่า
- [x] v1.5 — เครื่องมือกราฟ:
  - อินดิเคเตอร์ (IndicatorsSheet.tsx): `INDICATOR_DEFAULTS` มี desc/group (trend/momentum/volatility), ชุดสำเร็จรูป (ดูเทรนด์ EMA 20/50/200 · จังหวะเข้า RSI+MACD · ตั้ง stop Supertrend+ATR), ปุ่มเลือกค่าเร็ว, ค่าเริ่มต้น, เอาออกทั้งหมด · ตัวใหม่ `supertrend` (ทับกราฟ เขียว/แดง เว้นช่วงตอนกลับทิศ) และ `atr` (ช่องล่าง) — ช่องล่างดูจาก `INDICATOR_DEFAULTS[k].pane`
  - วาดเส้น (DrawSheet.tsx `TOOLS`): hline / trend / ray (ยืดถึงขอบ) / vline / rect / fib / measure (+ราคา, %, จำนวนแท่ง) · แม่เหล็ก `magnet` ดูดเข้า OHLC ภายใน 28px (`Geometry.toPoint(x, y, magnet)`) สลับได้ใน overlay · ย้อนกลับ `undo(symbol)` · drawings เก็บใน jsonb ไม่ต้อง migration
  - ปุ่มในหัวกราฟมีตัวเลขจำนวนอินดิเคเตอร์/เส้น · เปลี่ยนหุ้นแล้วล้าง series เก่าทันที (ไม่โชว์แท่งของตัวก่อน)
- [x] v1.6 — UX อินดิเคเตอร์/วาดเส้น:
  - IndicatorsSheet: การ์ด 2 คอลัมน์มีภาพตัวอย่าง (`indicators/Glyph.tsx`) + ชิปกรองหมวด · แตะตัวที่ใช้อยู่ = เปิดปรับค่า ไม่เพิ่มซ้ำ (ยกเว้น `MULTI` ema/sma) · ปรับค่าด้วย stepper มีผลทันที ปุ่ม ค่าเริ่มต้น/เอาออก/เสร็จ
  - DrawOverlay: แถบเครื่องมือด้านบนตอนวาด (สลับเครื่องมือ / แม่เหล็ก / ยกเลิก) + ป้ายขั้นตอน 1/2 · อย่าวางอะไรทับมุมล่างซ้าย (โลโก้ attribution)
  - ย้ายเส้น: เลือกเส้นก่อน แล้วลากตัวเส้น = ย้ายทั้งเส้น, ลากจุด = ปรับจุด (แม่เหล็กใช้กับจุด) · ChartView ดัก pointerdown แบบ capture บน host แล้วกัน touchstart/mousedown ไม่ให้ถึงกราฟ — เส้นที่ไม่ได้เลือกลากแล้วกราฟเลื่อนตามปกติ · `Confirm` render ผ่าน portal
- [x] v1.7 — Elliott Wave (เครื่องมือวาด ไม่ใช่อินดิเคเตอร์อัตโนมัติ — ตั้งใจ เพราะนับอัตโนมัติผิดบ่อย):
  - drawing type `elliott` (จุด 0–5) / `abc` (0, A, B, C) · วางไม่ครบได้: ปุ่ม "จบตรงนี้" ในป้ายด้านบน (`finish(symbol)`, ขั้นต่ำ `WAVE_MIN_POINTS` 3 / 2) → แสดงเป้าคลื่นถัดไป
  - `src/lib/elliott` (pure + test): `analyzeWaves(kind, prices)` → กฎ 3 ข้อ (คลื่น 2 ไม่เลยจุด 0, คลื่น 3 ไม่สั้นสุด, คลื่น 4 ไม่ทับคลื่น 1) + ทิศสลับ, อัตราส่วนแต่ละคลื่น, เป้า Fibonacci ของคลื่นถัดไป (strong = ระดับที่พบบ่อย), ระดับที่ทำให้นับผิด
  - วาดใน `drawWaves()` (DrawingsPrimitive): ช่วงผิดกฎเป็นสีแดง, ป้ายเลขคลื่นในวง, อัตราส่วนเฉพาะตอนเลือก, เส้นประเป้า + เส้นแดง "นับผิดถ้าผ่าน" · เลือกแล้วมีแถบ `WaveInfo` ใต้ toolbar (ผ่าน/ผิดกฎ + ปุ่มเตือนที่เป้า → `open('alerts', { createPrice })`)
  - ช่วยนับคลื่น (DrawSheet ปุ่มสีทอง → `requestSuggest()` → ChartView): `lib/elliott/suggest.ts` `zigzag(bars, t)` + `suggestWaves(bars)` ลอง threshold 3/5/8/13/21×ATR% บนแท่งตั้งแต่ขอบซ้ายจอถึงแท่งล่าสุด, ตัดชุดที่ราคาหลุดจุดนับผิดแล้ว (`waveBreak`), เอาเฉพาะชุดที่ผ่านกฎ + อัตราส่วนอยู่ใน `RANGE` (ขาที่ยังวิ่งเช็กแค่ขอบบน), ให้คะแนนตามความใกล้ fib ที่พบบ่อย → วางแบบดีสุดเป็นเส้นจริง + `suggestions` (ไม่ persist) ให้กด "แบบอื่น" สลับ · เลื่อนกราฟให้เห็นทั้งชุด
  - ราคาผ่านจุดนับผิดแล้ว: `waveBreak(kind, points, bars)` (ดู low/high หลังจุดสุดท้าย) → บนกราฟเลิกโชว์เป้า เส้นแดงทึบ "หลุด … แล้ว" · `WaveInfo` อธิบายความหมาย + ทางแก้: 0-1-2-3 → "ดูเป็น A–B–C", 0–4 → "ย้ายจุด 4" ไปต่ำสุดใหม่, ทุกแบบ "ให้แอปช่วยนับใหม่" (เก็บอันเก่าไว้ · ค้นตั้งแต่จุดเริ่มอันเก่า `requestSuggest(from)`) · ก่อนหลุดมีปุ่ม "เตือนถ้าหลุด"
  - ตอนเลือกเส้น price scale เว้นขอบบน (`scaleMargins.top` 0.14 / คลื่น 0.3) ไม่ให้ toolbar บังยอด
- [x] v1.8 — แก้ + เสริม:
  - check-alerts: อินดิเคเตอร์หุ้น US เช็กแท่งละครั้ง นาทีถัดจากแท่งปิดจริง (`usBarEnd` เริ่ม 9:30 / ตัดที่ปิดตลาด + `barClosedJustNow` ใน marketClock) — ไม่ส่งซ้ำหลังปิด/วันหยุด · crypto ยังใช้ขอบเวลา UTC
  - ปุ่ม "พอดีจอ" อยู่ล่างสุดของช่องราคาเสมอ (`fitButtonStyle`)
  - Elliott "เตือนถ้าหลุด" = alert `price` ผูก `drawingId` ของคลื่น ราคาตาม `invalid` อัตโนมัติ (sync ใน `WaveInfo`) ลบเมื่อไม่มีระดับหลุด
  - พอร์ตแท็บ "สรุป": `tradeStats(realized)` (อัตราชนะ, เฉลี่ยกำไร/ขาดทุน, profit factor, ดี/แย่สุด, รายเดือน) · `computePortfolio(trades, 'avg'|'fifo')` + ตั้งค่า `costMethod` (เฉพาะเครื่อง; แจ้งเตือนจากทุน/เส้นทุนบนกราฟ/เซิร์ฟเวอร์ใช้ avg เสมอ) · TradeForm ประมาณกำไรแบบ FIFO ด้วยการจำลองขาย
  - ย้อนดู (Replay): `store/replayStore.ts` + ปุ่มในหัวกราฟ → แตะแท่งเริ่ม · ChartView เก็บแท่งทั้งหมดใน `fullRef` และ `candlesRef` = ส่วนที่โชว์ (indicator/คลื่น/ช่วยนับใช้แค่ส่วนนี้) · ราคา live เข้า fullRef · ไม่โหลดแท่งเก่าระหว่างย้อน · เปลี่ยนหุ้น/tf = ออก
  - Elliott: อัตราส่วนแต่ละคลื่นโชว์ค้างตลอด (ป้ายมีพื้นหลัง `pillText`) · A–B–C ครบ 4 จุด → เป้า "กลับตัว" ย้อน 0.382/0.618*/1 ของทั้ง 0→C จาก C, `invalid` = C ("C ยังไม่จบถ้าผ่าน", หลุดแล้วมีปุ่ม "ย้ายจุด C") · WaveInfo โชว์ช่วงเป้าที่ไปได้ (ต่ำสุด–สูงสุด)
  - สีคลื่น: A–B–C ใช้ `ABC_COLOR` (ส้ม) เสมอ, 1–5 ใช้สีที่เลือก (ถ้าเป็นส้มเปลี่ยนเป็นฟ้า) — `waveColor()` ใน drawingStore ตอนสร้าง/สลับชนิด · persist v2 migrate abc เก่าเป็นส้ม · ป้าย A–B–C อยู่ห่างจุดกว่า (36px) และอัตราส่วนอยู่ซ้ายเส้น ไม่ทับกับ 1–5
  - timeframe 1 เดือน: key `'1M'` (M ใหญ่ ตาม Binance; `'1m'` = นาที) ป้าย "1M" · TF_SECONDS ~30 วัน (ใช้วางเส้นเลยแท่งสุดท้ายเท่านั้น) · Alpaca `1Month` · Yahoo `1mo` + `mergeMonthTail` + `withToday` รวมราคาเดือนนี้ (us-data deploy แล้ว v6)
- [x] v1.9 — Elliott รอบสอง:
  - `analyzeWaves(kind, prices, { diagonal })` คืนเพิ่ม `pattern` (impulse/diagonal/zigzag/flat/expanded, `PATTERN_TH`), `notes` (แนวทาง — ไม่ผิดกฎ แสดงเหลือง △ เฉพาะตอนไม่ผิดกฎ), `confidence` low/mid/high (`waveFit` ความใกล้ TYPICAL ของ pattern − โน้ต), `canBeDiagonal`, `zone` (เป้าที่ตรงกับวิธีที่สอง: คลื่น 5 = 0.618×(0→3), A = ปลายคลื่น 4, C ของ Flat = ปลาย A, กลับตัว = ปลาย B · ห่างไม่เกิน 8%), `invalidSide` (ทิศที่ทำให้หลุด — abc ครบ 4 จุดหลุดเมื่อไปต่อเลย C) · `waveBreak(..., opts)` ใช้ invalidSide · alert "เตือนถ้าหลุด" ก็ใช้ invalidSide
  - Diagonal: `Drawing.variant = 'diagonal'` (ปุ่ม "ดูเป็น Diagonal" เมื่อผิดแค่คลื่น 4 ทับ 1) — ไม่เช็กทับคลื่น 1, คลื่น 4 ห้ามเลยปลาย 2
  - A–B–C: B/A <0.9 zigzag, ≤1.05 flat, >1.05 expanded, >1.382 ผิด · เป้า C ตาม pattern · abc 2–3 จุดก็มี invalid (B เกิน 138% / ย้อนเลย B)
  - `waveChannel(kind, pts, diagonal)` เส้นประจางยาวถึงขอบขวา · `Drawing.show` {targets, ratios, channel} ชิปใน WaveInfo · ฟิลด์ใหม่ sync ใน jsonb (`drawingToRow`)
  - "นับต่อ" (`continueFrom`) เริ่ม A–B–C จากจุด 5 / 1–5 จาก C · ช่วยนับ: RANGE ยอม flat, คะแนน `waveFit` + `waveConfirm` (วอลุ่มคลื่น 3 สูงสุด, RSI divergence ที่ 5/C) → `reasons` ขึ้นในแถบ "ร่างจากแอป"
- [x] v1.10 — หน้าจอคอม (≥1024px = Tailwind `lg`, `useDesktop()` ใน lib/hooks): มือถือ (<1024) ต้องเหมือนเดิม — style ใหม่ใส่หลัง `lg:` เท่านั้น
  - `SideNav` (layout/SideNav.tsx, ใช้ `NAV_ITEMS` จาก BottomNav) ซ้าย: 220px มีชื่อ (xl) / 76px ไอคอน · BottomNav `lg:hidden` · `.app` เป็น row ด้วย CSS media (class `.app` ไม่อยู่ใน layer — `lg:flex-row` ชนะไม่ได้)
  - หน้ากราฟ: `DrawRail` (chart/DrawRail.tsx เครื่องมือ `TOOLS` แนวตั้ง + tooltip) | กราฟ | `WatchPanel` (markets/WatchPanel.tsx, ยุบได้ `settings.deskWatch`)
  - BottomSheet / Confirm = dialog กลางจอบน lg (`dialog-in`) · `Page` เนื้อหา max-w 1120 กลางจอ · พอร์ต/ตลาด/แจ้งเตือน/ตั้งค่า จัดคอลัมน์ด้วย `lg:grid` / `lg:columns-2`
  - คีย์ลัด `lib/shortcuts.ts` (`shortcutFor` pure + test, `SHORTCUT_HELP`) ต่อ store ใน `useShortcuts` (App.tsx): `/` Ctrl+K ค้นหา · 1–9 timeframe · Alt+1–5 หมวด (อ่าน `e.code` เพราะ Mac) · Delete ลบเส้นที่เลือก · Ctrl+Z · Esc · ? · ไม่ทำงานตอนพิมพ์ในช่อง / ตอนมี dialog
  - เมาส์: `cursor: pointer`, hover, scrollbar บาง (`@media (hover: hover)`) · บนคอมเลือกข้อความได้
  - lightweight-charts 5.4 `logicalToCoordinate(ไม่ใช่จำนวนเต็ม)` คืน 0 → `Geometry.x` คำนวณจากแท่งเต็มสองข้างแล้วเฉลี่ย (ไม่งั้นเส้นที่วางบน 1D ไปกองขอบซ้ายตอนดู 1W/1M)
  - คลื่นหลายชุด: เป้า/จุดนับผิด/channel วาดทีละชุด = ชุดที่เลือก ไม่งั้นชุดที่แก้ล่าสุด (`waveFocus` ใน Renderer) · ป้ายขึ้นต้น "1–5 ·" / "A–B–C ·" / "Diagonal ·" · สวิตช์รวม `waveTargets` (drawingStore, persist) ใน DrawRail ปุ่ม target + DrawSheet
  - "ไปที่คลื่น" (ChartView `offWave` / `jumpToWave`): ชุดล่าสุดอยู่นอกจอทั้งชุด → ปุ่มมุมบน · โหลดแท่งเก่า (`loadOlder`, ใช้ร่วมกับ infinite scroll) จนครอบจุดแรก แล้ว `setVisibleLogicalRange` + พอดีจอ + เลือกชุดนั้น · `minBarSpacing: 0.1` ให้ซูมออกพอสำหรับคลื่นยาวบน tf เล็ก
  - อย่ารัน `prettier --write` ทั้งไฟล์ (ไม่มี config — จัดรูปแบบใหม่ทั้งไฟล์)
- [x] v1.11 — รูปแบบเส้น + ซ่อนทีละเส้น:
  - Drawing มี `dash` ('dashed'|'dotted', ไม่มี = ทึบ) · `width` (1 บาง / 3 หนา, ไม่มี = ปกติ) · `off` (ซ่อนเส้นเดียว) · `labels` ('minor' i ii iii / a b c · 'paren' (1) (A), ไม่มี = 1 2 3 / A B C ผ่าน `waveLabel()` ใน lib/elliott) · `noRing` — sync ผ่าน `pickLook` ใน sync.ts (เพิ่มฟิลด์ใหม่ต้องใส่ `LOOK_KEYS`)
  - แถบเครื่องมือเส้นที่เลือก: ปุ่ม "รูปแบบ" เปิด `StylePanel` (สี / เส้น / ความหนา / ป้ายคลื่น / วงกลม) แทนที่ WaveInfo ชั่วคราว · ปุ่มตาขีด = ซ่อนเส้นนี้ · เปิดกลับในรายการของ DrawSheet (ปุ่มตาต่อแถว, แตะแถว = แสดง + เลือก)
  - เส้น `off` ไม่วาด ไม่ hit-test ไม่นับเป็น waveFocus / "ไปที่คลื่น"
  - มีเส้นที่ซ่อน → ชิป "แสดงเส้นที่ซ่อน (N)" มุมซ้ายบนกราฟ (ChartView `offCount`) — บนมือถือ crosshair ที่ค้างหลังแตะจะแทนแถวปุ่มหัวกราฟด้วย OHLC ทำให้เข้าเมนูวาดเส้นไม่ได้

