# ChartPocket

แอปดูกราฟเทรดบนมือถือ (PWA) — crypto (Binance) + หุ้น US (Yahoo ผ่าน Edge Function `us-data` ไม่ต้องใช้ key / Alpaca ถ้าใส่ key = เรียลไทม์), indicators, วาดเส้น, watchlist,
แจ้งเตือนราคา (ในแอป + Web Push ตอนปิดแอป) และพอร์ตจากการบันทึกรายการซื้อขาย

- Spec: [TRADING_CHART_APP_SPEC.md](TRADING_CHART_APP_SPEC.md)
- เว็บ (หลัง deploy): https://ntptan.github.io/chartpocket/

> เครื่องมือดูกราฟเท่านั้น — ไม่ใช่คำแนะนำการลงทุน

## รันในเครื่อง

```bash
npm install
npm run dev        # http://localhost:5173/chartpocket/
npm test           # unit tests (indicators, portfolio, alerts, csv, market clock)
npm run build      # typecheck + build → dist/
```

ไม่ใส่ `.env` ก็ใช้ได้ (โหมดเก็บข้อมูลในเครื่องอย่างเดียว ไม่มี login/sync/push)

## ตั้งค่าครั้งแรก (ทำเอง)

### 1. Supabase (โปรเจกต์ใหม่ แยกจาก ET Works)
1. สร้างโปรเจกต์ใหม่ที่ supabase.com
2. SQL Editor → รัน `supabase/migrations/20261215100000_init.sql`
3. Authentication → URL Configuration
   - Site URL: `https://ntptan.github.io/chartpocket/`
   - Redirect URLs: `https://ntptan.github.io/chartpocket/` และ `http://localhost:5173/chartpocket/`
   - (ถ้าจะใช้ Google) Authentication → Providers → Google
4. สร้าง VAPID key: `node scripts/gen-vapid.mjs`
5. ตั้ง secrets ของ Edge Function (Dashboard → Edge Functions → Secrets หรือ CLI):
   ```bash
   supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com \
     CRON_SECRET=<สุ่มยาวๆ> ALPACA_KEY_ID=... ALPACA_SECRET_KEY=...
   ```
   (ALPACA_* ไม่ใส่ก็ได้ — ไม่มีจะใช้ราคาจาก Yahoo แทน)
6. Deploy function: `supabase functions deploy check-alerts --no-verify-jwt`
7. SQL Editor → ใส่ Vault แล้วรัน cron:
   ```sql
   select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
   select vault.create_secret('<ค่าเดียวกับ CRON_SECRET>', 'cron_secret');
   ```
   แล้วรัน `supabase/migrations/20261215100100_cron_check_alerts.sql`

### 2. GitHub Pages
1. GitHub Pages แบบฟรีต้องเป็น repo **public** (Settings → General → Change visibility) หรือใช้ GitHub Pro
2. Settings → Pages → Source: **GitHub Actions**
3. Settings → Secrets and variables → Actions → **Variables**:
   `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_VAPID_PUBLIC_KEY` (ค่าสาธารณะเท่านั้น)
4. push ขึ้น `main` → deploy อัตโนมัติ

### 3. ในแอป
- หุ้น US ใช้ได้ทันทีผ่าน Edge Function `us-data` (deploy แบบ verify_jwt=false) · อยากได้ราคาเรียลไทม์: Settings → ใส่ Alpaca API key (Paper Trading ฟรี) — เก็บในเครื่องเท่านั้น
- Settings → Account → login เพื่อ sync ข้ามเครื่อง และเปิด push
- iPhone: Share → Add to Home Screen ก่อน ถึงจะรับ push ได้ (iOS 16.4+)

## โครงสร้าง
- `src/lib/indicators` · `src/lib/portfolio` · `src/lib/alerts` — pure functions + Vitest
  (portfolio / alerts / marketClock / indicators ถูกคัดลอกไป `supabase/functions/_shared` ด้วย `npm run sync-shared` ตอน build — แก้ที่ `src/lib` เท่านั้น)
- `src/lib/data` — `DataProvider` (Binance, Alpaca, usFree = Yahoo ผ่าน us-data), WebSocket reconnect, market clock
- `src/lib/sync.ts` — local-first sync (updatedAt ใหม่กว่าชนะ, ลบแบบ soft delete)
- `src/components/chart` — ChartView, indicator panes, drawing primitives + magnifier
- `supabase/functions/check-alerts` — ตรวจ alert ทุก 1 นาที + Web Push
