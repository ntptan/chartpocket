# ChartPocket — เว็บแอปดูกราฟเทรดบนมือถือ (PWA)

## อ่านก่อนเริ่มงานทุกครั้ง
- spec ทั้งหมดอยู่ใน `TRADING_CHART_APP_SPEC.md` — อ่านให้ครบก่อนเขียนโค้ด
- ทำทีละ Phase ตามหัวข้อ 8 ของ spec ห้ามข้าม Phase
- จบแต่ละ Phase: `npm run build` ผ่าน, ไม่มี TypeScript error, ทดสอบที่ viewport 390×844
- จบแล้วติ๊ก Phase ในรายการด้านล่าง และสรุปสิ่งที่ต้องทดสอบบนมือถือจริง

## กฎสำคัญ
- Tech stack ตาม spec หัวข้อ 2 (Vite + React 18 + TS + Tailwind + lightweight-charts v5 + Zustand) — ห้ามเปลี่ยนโดยไม่ถาม
- ห้ามใช้ชื่อ / โลโก้ / สี brand ของ TradingView และห้ามปิด `attributionLogo` ของ lightweight-charts
- Mobile-first: touch target ≥ 44px, เมนูเป็น bottom sheet, `100dvh`, safe-area
- Binance base URL ต้องตั้งค่าได้ — ใช้ `data-api.binance.vision` เป็นค่าเริ่มต้น / สำรอง
  (`api.binance.com` บล็อก IP สหรัฐฯ ซึ่งรวมถึงเครื่อง cloud และ Supabase Edge Function บางภูมิภาค)
- ห้าม commit `.env`, service_role key, VAPID private key — ใช้ Supabase Secrets
- Supabase ของโปรเจกต์นี้แยกจาก ET Works — project `chartpocket` ref `pehbhgfgqscpthyquide` (eu-west-1). ตั้งค่าแล้ว 2026-12-15: init + cron migration, Auth URL, secrets VAPID_*/CRON_SECRET, Vault project_url/cron_secret, deploy check-alerts (verify_jwt=false). ยังไม่ตั้ง ALPACA_* (server ตรวจหุ้น US ไม่ได้จนกว่าจะใส่) · URL/anon/VAPID public เป็นค่า default ใน deploy.yml
- ราคาหุ้น US มาจาก Alpaca · แอปไม่เชื่อมกับโบรก — พอร์ตคำนวณจากรายการซื้อขายที่ผู้ใช้บันทึกเอง (spec 4.7)
- logic คำนวณพอร์ต (`src/lib/portfolio/`) และตรวจ alert (`src/lib/alerts/`) เป็น pure function + เขียน test ก่อน implement
- ทุกตาราง Supabase เปิด RLS `user_id = auth.uid()`, เปลี่ยน schema ผ่านไฟล์ migration ใหม่เท่านั้น
- Alpaca key ผู้ใช้กรอกใน Settings เก็บ localStorage เท่านั้น ห้ามอยู่ใน repo หรือ bundle

## หมายเหตุการ implement
- indicators อยู่ใน `src/lib/indicators/index.ts` ไฟล์เดียว (ไม่แยกไฟล์ตาม spec หัวข้อ 6)
- logic ที่ใช้ทั้งแอปและ Edge Function: `src/lib/{alerts,portfolio,indicators}` + `src/lib/data/marketClock.ts` → `npm run sync-shared` คัดลอกไป `supabase/functions/_shared` (อย่าแก้ไฟล์ใน _shared ตรงๆ)
- Zustand v5: selector ห้ามคืน array/object ใหม่ทุกครั้ง (เช่น `.filter()` ใน selector) → loop ไม่รู้จบ ให้เลือก state ดิบแล้วใช้ `useMemo`
- Tailwind v4: class ที่ใช้กับ `@apply` ต้องประกาศด้วย `@utility`
- ทดสอบ UI: Playwright ที่ 390×844 โดย mock Binance REST + WebSocket (เครื่อง cloud ต่อ Binance/Alpaca ตรงไม่ได้)
- Supabase migration ใหม่ต้องเป็นไฟล์ใหม่ใน `supabase/migrations/` และรันซ้ำได้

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
