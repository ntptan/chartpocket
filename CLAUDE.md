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
- Supabase ของโปรเจกต์นี้แยกจาก ET Works
- ราคาหุ้น US มาจาก Alpaca · แอปไม่เชื่อมกับโบรก — พอร์ตคำนวณจากรายการซื้อขายที่ผู้ใช้บันทึกเอง (spec 4.7)
- logic คำนวณพอร์ต (`src/lib/portfolio/`) และตรวจ alert (`src/lib/alerts/`) เป็น pure function + เขียน test ก่อน implement
- ทุกตาราง Supabase เปิด RLS `user_id = auth.uid()`, เปลี่ยน schema ผ่านไฟล์ migration ใหม่เท่านั้น
- Alpaca key ผู้ใช้กรอกใน Settings เก็บ localStorage เท่านั้น ห้ามอยู่ใน repo หรือ bundle

## Phase
- [ ] Phase 1 — Chart พื้นฐาน
- [ ] Phase 2 — Indicators
- [ ] Phase 3 — Watchlist + Search + Persist
- [ ] Phase 3.5 — หุ้น US (Alpaca)
- [ ] Phase 4 — Drawing Tools + In-app Alerts (price / hline)
- [ ] Phase 4.5 — Portfolio (บันทึกซื้อขาย รอบแรก) + alert จากทุนเฉลี่ย
- [ ] Phase 5 — PWA + Supabase Sync + Deploy
- [ ] Phase 6 — Background Push Alerts
- [ ] Phase 6.5 — Portfolio + Alerts รอบถัดไป (split, ปันผล, เงินบาท, CSV, alert indicator/trailing)
