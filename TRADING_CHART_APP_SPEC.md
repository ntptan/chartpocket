# 📈 Mobile Trading Chart Web App — Project Spec

> เว็บแอปดูกราฟเทรดสไตล์ TradingView เน้นใช้บนโทรศัพท์เป็นหลัก (mobile-first, PWA)
> ไฟล์นี้คือ spec สำหรับให้ Claude Code อ่านแล้วพัฒนาต่อทีละ Phase

---

## 0. คำสั่งสำหรับ Claude Code (อ่านก่อน)

- อ่านไฟล์นี้ทั้งหมดก่อนเริ่มเขียนโค้ด
- ทำทีละ **Phase** ตามลำดับ (ดูหัวข้อ 8) ห้ามข้าม Phase
- จบแต่ละ Phase ต้อง: รัน `npm run build` ผ่าน, ไม่มี TypeScript error, ทดสอบบน viewport มือถือ (390×844)
- UI ทั้งหมดออกแบบสำหรับ **นิ้วโป้งมือเดียว** ก่อน แล้วค่อยขยายเป็น desktop
- ห้ามใช้ชื่อ / โลโก้ / สี brand ของ TradingView — ตั้งชื่อแอปเอง (ชื่อชั่วคราว: **`ChartPocket`**)
- ข้อความ UI ใช้ภาษาอังกฤษเป็นหลัก (เตรียม i18n รองรับภาษาไทยไว้ใน Phase หลัง)

---

## 1. เป้าหมาย

| ข้อ | รายละเอียด |
|---|---|
| ผู้ใช้หลัก | ตัวเอง (เทรด crypto) ใช้บนมือถือ |
| ตลาดเริ่มต้น | Crypto (Binance spot) — ฟรี, real-time, ไม่ต้องใช้ API key |
| สิ่งที่ต้องได้ | กราฟแท่งเทียน real-time, เปลี่ยน timeframe, indicator พื้นฐาน, วาดเส้น, watchlist, แจ้งเตือนราคา |
| Deploy | GitHub Pages (static) + Supabase (login, sync ข้อมูล, alert) |
| ติดตั้งเป็นแอป | PWA — Add to Home Screen บน iOS/Android |

---

## 2. Tech Stack

| ส่วน | เลือกใช้ | เหตุผล |
|---|---|---|
| Build | **Vite** + **TypeScript** | เร็ว, static output ไป GitHub Pages ได้เลย |
| UI | **React 18** | component ชัดเจน |
| Styling | **Tailwind CSS** | ทำ mobile-first ง่าย |
| Chart | **lightweight-charts** (v5, open-source โดย TradingView, Apache-2.0) | เบา, เร็วบนมือถือ, หน้าตาเหมือน TradingView |
| State | **Zustand** | เบา, persist ลง localStorage ได้ |
| Data | Binance REST + WebSocket (public) | ฟรี, ไม่ต้อง key |
| Indicators | เขียนเองใน `src/lib/indicators/` (pure functions) | ควบคุมได้, test ง่าย |
| Backend (Phase 5+) | **Supabase** (Auth, Postgres, Edge Functions, Cron) | sync watchlist/drawings/alerts ข้ามเครื่อง |
| PWA | **vite-plugin-pwa** | manifest + service worker |
| Test | **Vitest** | test indicators |

> ⚠️ lightweight-charts ต้องคง attribution ของ TradingView ไว้ (option `attributionLogo` ค่า default = true) ตามเงื่อนไข license — อย่าปิด

---

## 3. Data Source — Binance Public API

### REST (ประวัติแท่งเทียน)
```
GET https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1h&limit=500
```
Response แต่ละแถว: `[openTime, open, high, low, close, volume, closeTime, ...]` (ราคาเป็น string → แปลงเป็น number)

โหลดย้อนหลังเพิ่มเมื่อเลื่อนกราฟไปซ้าย: ใช้ `endTime=<openTime ของแท่งแรก - 1>`

### WebSocket (real-time)
```
wss://stream.binance.com:9443/ws/btcusdt@kline_1h
```
- field `k` = แท่งปัจจุบัน, `k.x === true` = แท่งปิดแล้ว
- ใช้ `series.update(bar)` อัปเดตแท่งล่าสุด

### Ticker สำหรับ Watchlist
```
wss://stream.binance.com:9443/ws/!miniTicker@arr
```
หรือ combined stream เฉพาะ symbol ที่อยู่ใน watchlist

### Timeframes ที่รองรับ
`1m, 5m, 15m, 30m, 1h, 4h, 1d, 1w`

### ข้อกำหนด
- WebSocket ต้อง **auto-reconnect** (exponential backoff 1s → 30s)
- ปิด socket เมื่อแอปไป background (`visibilitychange`) และเปิดใหม่ + โหลดแท่งที่ขาดเมื่อกลับมา
- ทำ data layer เป็น interface `DataProvider` เพื่อเพิ่มแหล่งอื่นภายหลัง (เช่น หุ้นไทย / forex)

```ts
interface DataProvider {
  getCandles(symbol: string, tf: Timeframe, opts?: { endTime?: number; limit?: number }): Promise<Candle[]>;
  subscribeCandles(symbol: string, tf: Timeframe, cb: (c: Candle, closed: boolean) => void): () => void;
  searchSymbols(query: string): Promise<SymbolInfo[]>;
}
```

---

## 4. Features

### 4.1 Chart (core)
- [ ] Candlestick + Volume histogram (pane ล่าง)
- [ ] เปลี่ยนประเภทกราฟ: Candle / Heikin-Ashi / Line / Area
- [ ] Pinch zoom, drag pan, double-tap = reset zoom
- [ ] Long-press = crosshair + แสดง OHLCV ด้านบน (ไม่ใช่ hover แบบ desktop)
- [ ] Infinite scroll ซ้าย = โหลดประวัติเพิ่ม
- [ ] ราคาล่าสุด + % change แสดงบน header
- [ ] Dark / Light theme (default dark)

### 4.2 Indicators
Overlay บนกราฟราคา:
- [ ] SMA, EMA (ตั้ง period ได้, หลายเส้นได้)
- [ ] Bollinger Bands
- [ ] VWAP

Pane แยกด้านล่าง:
- [ ] RSI (14) + เส้น 30/70
- [ ] MACD (12, 26, 9)
- [ ] Stochastic RSI

ข้อกำหนด:
- indicator ทุกตัวเป็น pure function `(candles: Candle[], params) => Point[]` อยู่ใน `src/lib/indicators/`
- มี unit test เทียบค่ากับชุดข้อมูลตัวอย่าง
- อัปเดตแบบ incremental เมื่อแท่งใหม่เข้ามา (ไม่ต้องคำนวณใหม่ทั้งหมด ถ้าทำได้)
- แก้ไข params ผ่าน bottom sheet

### 4.3 Drawing Tools
lightweight-charts ไม่มี drawing tools ในตัว → ทำเองด้วย **Series Primitives API** (หรือ canvas overlay)
- [ ] Horizontal line (ใช้ทำแนวรับ-แนวต้าน + ผูกกับ alert ได้)
- [ ] Trend line
- [ ] Rectangle (zone)
- [ ] Fibonacci retracement
- [ ] ลบ / แก้ไข / ซ่อนทั้งหมด
- บันทึก drawings แยกตาม symbol (เก็บเป็นพิกัด `time` + `price` ไม่ใช่ pixel)
- บนมือถือ: แตะเลือกเครื่องมือ → แตะจุดที่ 1 → แตะจุดที่ 2 (ไม่ใช้ drag เพราะชนกับ pan)
- มีแว่นขยาย (magnifier) ตอนวางจุด เพราะนิ้วบังกราฟ

### 4.4 Watchlist
- [ ] รายการ symbol + ราคาสด + % 24h (สีเขียว/แดง)
- [ ] เพิ่ม/ลบ/ลากเรียงลำดับ
- [ ] Mini sparkline (optional)
- [ ] แตะ = เปิดกราฟ symbol นั้น
- [ ] Symbol search (ค้นจาก `GET /api/v3/exchangeInfo`, cache ไว้ใน localStorage 24 ชม.)

### 4.5 Price Alerts
- [ ] ตั้ง alert: ราคา ข้ามขึ้น / ข้ามลง / แตะเส้น horizontal line
- [ ] Phase 4: แจ้งเตือนเมื่อแอปเปิดอยู่ (in-app toast + vibration)
- [ ] Phase 6: แจ้งเตือนตอนแอปปิด → Supabase Edge Function + Cron เช็คราคาทุก 1 นาที → **Web Push**
  - iOS ต้องติดตั้งเป็น PWA (Add to Home Screen) ก่อน ถึงจะรับ push ได้ (iOS 16.4+)

### 4.6 Layout / Settings
- [ ] จำ symbol, timeframe, indicators ล่าสุด (persist)
- [ ] ตั้งค่า timezone (default Asia/Bangkok)
- [ ] สีแท่งเทียน custom

---

## 5. Mobile UX (สำคัญที่สุด)

```
┌─────────────────────────┐
│ BTCUSDT ▾   67,250.12   │  ← Header: แตะชื่อ = เปิด search
│ +2.35%   O H L C V      │     แถว OHLC โชว์ตอน long-press
├─────────────────────────┤
│                         │
│       CHART AREA        │  ← เต็มจอให้มากที่สุด
│                         │
├─────────────────────────┤
│  RSI pane (ถ้าเปิด)      │
├─────────────────────────┤
│ 1m 5m 15m 1h 4h 1D  ⋯  │  ← Timeframe bar (scroll แนวนอน)
├─────────────────────────┤
│  📊   ✏️   ⭐   🔔   ⚙️  │  ← Bottom nav: Indicators/Draw/Watchlist/Alerts/Settings
└─────────────────────────┘
```

กฎ:
- Touch target ≥ 44×44 px
- เมนูทั้งหมดเป็น **bottom sheet** (ไม่ใช้ modal กลางจอ / dropdown เล็กๆ)
- รองรับ safe-area (`env(safe-area-inset-bottom)`) สำหรับ iPhone ที่มี home indicator
- ใช้ `100dvh` ไม่ใช้ `100vh`
- ป้องกัน browser zoom / pull-to-refresh ทับ gesture ของกราฟ (`touch-action: none` บน chart container, `overscroll-behavior: none`)
- แนวนอน (landscape) = ซ่อน bottom nav, กราฟเต็มจอ
- Haptic feedback (`navigator.vibrate`) ตอนวางจุด drawing / alert trigger (Android เท่านั้น)
- Performance: 60fps ตอน pan บนมือถือระดับกลาง, จำกัดข้อมูลในหน่วยความจำ ~5,000 แท่ง/symbol

---

## 6. โครงสร้างโปรเจกต์

```
chartpocket/
├── public/
│   ├── icons/                 # PWA icons 192, 512, maskable
│   └── manifest.webmanifest   # (หรือ generate ผ่าน vite-plugin-pwa)
├── src/
│   ├── main.tsx
│   ├── App.tsx
│   ├── components/
│   │   ├── chart/
│   │   │   ├── ChartView.tsx         # สร้าง chart instance, จัดการ series
│   │   │   ├── IndicatorPane.tsx
│   │   │   ├── OhlcLegend.tsx
│   │   │   └── drawings/             # primitives: HLine, TrendLine, Rect, Fib
│   │   ├── layout/
│   │   │   ├── Header.tsx
│   │   │   ├── TimeframeBar.tsx
│   │   │   ├── BottomNav.tsx
│   │   │   └── BottomSheet.tsx
│   │   ├── watchlist/
│   │   ├── alerts/
│   │   └── search/SymbolSearch.tsx
│   ├── lib/
│   │   ├── data/
│   │   │   ├── DataProvider.ts       # interface
│   │   │   ├── binance.ts            # REST + WS implementation
│   │   │   └── ws.ts                 # reconnecting websocket helper
│   │   ├── indicators/
│   │   │   ├── sma.ts  ema.ts  rsi.ts  macd.ts  bb.ts  vwap.ts  stochRsi.ts
│   │   │   └── __tests__/
│   │   ├── heikinAshi.ts
│   │   └── supabase.ts               # Phase 5
│   ├── store/
│   │   ├── chartStore.ts             # symbol, tf, chartType, indicators
│   │   ├── drawingStore.ts
│   │   ├── watchlistStore.ts
│   │   └── alertStore.ts
│   ├── types.ts                      # Candle, Timeframe, SymbolInfo, Drawing, Alert
│   └── styles/index.css
├── supabase/                         # Phase 5-6
│   ├── migrations/
│   └── functions/check-alerts/
├── .github/workflows/deploy.yml      # build → GitHub Pages
├── vite.config.ts                    # base: '/chartpocket/'
└── package.json
```

### Types หลัก
```ts
type Timeframe = '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1d' | '1w';

interface Candle { time: number; open: number; high: number; low: number; close: number; volume: number; } // time = unix seconds

interface Drawing {
  id: string; symbol: string;
  type: 'hline' | 'trend' | 'rect' | 'fib';
  points: { time: number; price: number }[];
  color: string; locked?: boolean;
}

interface Alert {
  id: string; symbol: string;
  condition: 'cross_up' | 'cross_down';
  price: number; active: boolean;
  note?: string; triggeredAt?: number;
}
```

---

## 7. Supabase Schema (Phase 5+)

```sql
create table watchlists (
  user_id uuid references auth.users primary key,
  symbols text[] not null default '{}',
  updated_at timestamptz default now()
);

create table drawings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users not null,
  symbol text not null,
  data jsonb not null,
  updated_at timestamptz default now()
);

create table alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users not null,
  symbol text not null,
  condition text check (condition in ('cross_up','cross_down')),
  price numeric not null,
  active boolean default true,
  note text,
  last_price numeric,          -- ใช้ตรวจการข้ามราคา
  triggered_at timestamptz
);

create table push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users not null,
  subscription jsonb not null,
  created_at timestamptz default now()
);
```
- เปิด **RLS** ทุกตาราง: `user_id = auth.uid()`
- Edge Function `check-alerts`: รันทุก 1 นาที (pg_cron) → ดึงราคาจาก Binance `/api/v3/ticker/price` → เทียบกับ `last_price` → ถ้าข้าม ส่ง Web Push (VAPID) → set `active=false`
- เก็บ VAPID private key ใน Supabase secrets เท่านั้น ห้าม commit

---

## 8. Roadmap (ทำทีละ Phase)

### Phase 1 — Chart พื้นฐาน
- Setup Vite + React + TS + Tailwind
- `binance.ts`: getCandles + subscribeCandles (auto-reconnect)
- `ChartView` แสดง candle + volume, real-time update
- Header + TimeframeBar, เปลี่ยน TF ได้
- Infinite scroll โหลดประวัติ
- ✅ Done เมื่อ: เปิดบนมือถือแล้วเห็น BTCUSDT ขยับ real-time, pinch/pan ลื่น

### Phase 2 — Indicators
- เขียน indicators ทั้งหมด + Vitest
- Overlay (SMA/EMA/BB/VWAP) + pane แยก (RSI/MACD/StochRSI)
- Bottom sheet เพิ่ม/ลบ/แก้ params
- Chart type: Heikin-Ashi, Line, Area
- ✅ Done เมื่อ: ค่า RSI/MACD ตรงกับ TradingView (คลาดเคลื่อน < 0.1)

### Phase 3 — Watchlist + Search + Persist
- Symbol search (exchangeInfo + cache)
- Watchlist real-time ด้วย combined WS stream
- Zustand persist ลง localStorage
- ✅ Done เมื่อ: ปิดแอปเปิดใหม่ ทุกอย่างอยู่ครบ

### Phase 4 — Drawing Tools + In-app Alerts
- HLine, TrendLine, Rect, Fib ด้วย Series Primitives
- Tap-tap placement + magnifier
- Alert แบบ in-app (toast + vibrate) + สร้าง alert จาก HLine ได้
- ✅ Done เมื่อ: วาดเส้นบนมือถือได้แม่นโดยไม่ชนกับ pan

### Phase 5 — PWA + Supabase Sync + Deploy
- vite-plugin-pwa (manifest, icons, offline shell)
- Supabase Auth (magic link / Google)
- Sync watchlist / drawings / alerts
- GitHub Actions deploy ไป GitHub Pages
- ✅ Done เมื่อ: Add to Home Screen ได้, login แล้วข้อมูลตามไปทุกเครื่อง

### Phase 6 — Background Push Alerts
- Edge Function `check-alerts` + pg_cron
- Web Push (VAPID) + service worker รับ push
- ✅ Done เมื่อ: ล็อกจอแล้วยังได้แจ้งเตือนเมื่อราคาแตะ

### Backlog (ทีหลัง)
- Multi-chart layout (2–4 กราฟ) สำหรับแท็บเล็ต
- Replay mode (เล่นแท่งย้อนหลัง)
- Volume Profile
- Data provider อื่น: Bybit, OKX, หุ้น/forex
- Paper trading (จำลองเปิดออเดอร์บนกราฟ)
- i18n ภาษาไทย

---

## 9. Deploy — GitHub Pages

`vite.config.ts`
```ts
export default defineConfig({
  base: '/chartpocket/',
  plugins: [react(), VitePWA({ registerType: 'autoUpdate' /* ... */ })],
});
```

`.github/workflows/deploy.yml` — build เมื่อ push `main` → upload `dist/` ด้วย `actions/upload-pages-artifact` → `actions/deploy-pages`

Env (`.env`, ห้าม commit):
```
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
VITE_VAPID_PUBLIC_KEY=
```

---

## 10. ข้อควรระวัง

- Binance อาจถูกบล็อกในบางประเทศ/บาง network → ถ้าต่อไม่ได้ ลอง `data-api.binance.vision` (สำหรับ market data) และทำให้ base URL ตั้งค่าได้
- Rate limit REST: อย่าโหลดประวัติรัวๆ ตอน scroll (debounce + กันโหลดซ้ำ)
- `time` ใน lightweight-charts เป็น **วินาที** แต่ Binance ส่ง **มิลลิวินาที** → หาร 1000
- iOS Safari: WebSocket ถูกตัดเมื่อแอปไป background → ต้อง reconnect + backfill ตอนกลับมา
- แอปนี้เป็นเครื่องมือดูกราฟ ไม่ใช่คำแนะนำการลงทุน — ใส่ disclaimer ในหน้า Settings

---

## 11. Prompt เริ่มต้นสำหรับ Claude Code

```
อ่าน TRADING_CHART_APP_SPEC.md ทั้งหมด แล้วเริ่ม Phase 1
- สร้างโปรเจกต์ตามโครงสร้างในหัวข้อ 6
- ทำให้เสร็จตามเงื่อนไข "Done เมื่อ" ของ Phase 1
- รัน npm run build ให้ผ่านก่อนสรุปผล
- สรุปไฟล์ที่สร้าง และสิ่งที่ต้องทดสอบบนมือถือจริง
```

Phase ถัดไป:
```
ทำ Phase 2 ตาม spec — เขียน test ของ indicators ก่อน แล้วค่อย implement
```
