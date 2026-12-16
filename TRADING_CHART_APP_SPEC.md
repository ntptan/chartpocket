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
- ข้อความ UI ภาษาไทย (ตั้งแต่ v1.1 — ศัพท์เทรดที่คนไทยใช้ทับศัพท์คงไว้ เช่น RSI, MACD, Trailing stop)

---

## 1. เป้าหมาย

| ข้อ | รายละเอียด |
|---|---|
| ผู้ใช้หลัก | ตัวเอง (เทรดหุ้น US เป็นหลัก + crypto) ใช้บนมือถือ |
| ตลาดเริ่มต้น | Crypto (Binance spot) — ฟรี, real-time, ไม่ต้องใช้ API key |
| ตลาดหลักของผู้ใช้ | หุ้น US — ราคาจาก Alpaca (Phase 3.5) |
| พอร์ต | บันทึกรายการซื้อขายเอง → ทุนเฉลี่ย, กำไร/ขาดทุน, จุดซื้อขายบนกราฟ (Phase 4.5, 6.5) |
| สิ่งที่ต้องได้ | กราฟแท่งเทียน real-time, เปลี่ยน timeframe, indicator พื้นฐาน, วาดเส้น, watchlist, แจ้งเตือน, พอร์ต |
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

## 3.5 Data Source — หุ้น US (Alpaca Market Data, Phase 3.5)

ผู้ใช้เทรดหุ้น US เป็นหลัก → ดึงราคาหุ้น US จาก Alpaca Market Data (แอปนี้ไม่เชื่อมกับโบรกใดๆ — พอร์ตบันทึกเอง ดูหัวข้อ 4.7)

- สมัคร Alpaca แบบ **Paper Trading** (ฟรี ไม่มีเงินจริง) → ใช้ API key/secret ของ paper account ดึงข้อมูลอย่างเดียว
- แพ็กฟรี (Basic): ประวัติแท่งเทียนจาก feed `sip` ได้ แต่ **ล่าช้า 15 นาที**, real-time ได้เฉพาะ feed `iex` (เฉพาะการซื้อขายบนตลาด IEX ราว 2–3% ของ volume → ราคา/volume อาจต่างจากแอปโบรกเล็กน้อย) — ตรวจเงื่อนไขล่าสุดที่ docs ของ Alpaca ตอน implement
- REST: `GET https://data.alpaca.markets/v2/stocks/{symbol}/bars?timeframe=1Hour&limit=…&feed=iex` (header `APCA-API-KEY-ID`, `APCA-API-SECRET-KEY`)
- WebSocket: `wss://stream.data.alpaca.markets/v2/iex` → ส่ง auth message แล้ว subscribe `bars` / `trades`
- Symbol search: `GET https://paper-api.alpaca.markets/v2/assets?status=active&asset_class=us_equity` (cache 24 ชม. เหมือน exchangeInfo)
- ทำเป็น `AlpacaProvider implements DataProvider` — ห้ามแก้ BinanceProvider; เลือก provider ตามรูปแบบ symbol (`BINANCE:BTCUSDT`, `US:AAPL`)

ความปลอดภัยของ key:
- **ห้ามใส่ key ใน repo หรือ `.env` ที่ build เข้า bundle** (เว็บอยู่บน GitHub Pages ใครก็เปิดดูได้)
- ผู้ใช้กรอก key เองในหน้า Settings → เก็บใน localStorage ของเครื่องเท่านั้น (ไม่ sync ขึ้น Supabase)
- Phase 6 (alert ตอนปิดแอป) ใช้ key ชุดเดียวกันเก็บใน Supabase Secrets ฝั่ง Edge Function

ความต่างจาก crypto ที่ต้องรองรับ:
- ตลาดเปิด–ปิด (ไม่ใช่ 24/7): โชว์สถานะ Pre-market / Open / After-hours / Closed บน header (`GET /v2/clock`)
- ช่วงตลาดปิด/วันหยุด ไม่มีแท่ง → แกนเวลาไม่ต้องเว้นช่องว่าง
- แท่ง `1d`, `1w` ยึดวันทำการตามเวลา New York แต่แสดงเวลาตาม timezone ที่ตั้งไว้ (default Asia/Bangkok)
- ไม่มี % 24h → ใช้ % เทียบราคาปิดวันก่อน (previous close)

### อัตราแลกเปลี่ยน THB/USD (Phase 6.5)
- เรตย้อนหลังรายวันจากแหล่งฟรี เช่น `https://api.frankfurter.app/{YYYY-MM-DD}?from=USD&to=THB` (เรต ECB, ไม่มีวันหยุด → ใช้วันทำการก่อนหน้า) — ตรวจเงื่อนไขตอน implement
- cache เรตรายวันไว้ในเครื่อง (เรตย้อนหลังไม่เปลี่ยน)
- ทำเป็น `FxProvider` แยกจาก `DataProvider`

---

## 4. Features

### 4.1 Chart (core)
- [x] Candlestick + Volume histogram (pane ล่าง)
- [x] เปลี่ยนประเภทกราฟ: Candle / Heikin-Ashi / Line / Area
- [x] Pinch zoom, drag pan, double-tap = reset zoom
- [x] Long-press = crosshair + แสดง OHLCV ด้านบน (ไม่ใช่ hover แบบ desktop)
- [x] Infinite scroll ซ้าย = โหลดประวัติเพิ่ม
- [x] ราคาล่าสุด + % change แสดงบน header
- [x] Dark / Light theme (default dark)

### 4.2 Indicators
Overlay บนกราฟราคา:
- [x] SMA, EMA (ตั้ง period ได้, หลายเส้นได้)
- [x] Bollinger Bands
- [x] VWAP

Pane แยกด้านล่าง:
- [x] RSI (14) + เส้น 30/70
- [x] MACD (12, 26, 9)
- [x] Stochastic RSI

ข้อกำหนด:
- indicator ทุกตัวเป็น pure function `(candles: Candle[], params) => Point[]` อยู่ใน `src/lib/indicators/`
- มี unit test เทียบค่ากับชุดข้อมูลตัวอย่าง
- อัปเดตแบบ incremental เมื่อแท่งใหม่เข้ามา (ไม่ต้องคำนวณใหม่ทั้งหมด ถ้าทำได้)
- แก้ไข params ผ่าน bottom sheet

### 4.3 Drawing Tools
lightweight-charts ไม่มี drawing tools ในตัว → ทำเองด้วย **Series Primitives API** (หรือ canvas overlay)
- [x] Horizontal line (ใช้ทำแนวรับ-แนวต้าน + ผูกกับ alert ได้)
- [x] Trend line
- [x] Rectangle (zone)
- [x] Fibonacci retracement
- [x] ลบ / แก้ไข / ซ่อนทั้งหมด
- บันทึก drawings แยกตาม symbol (เก็บเป็นพิกัด `time` + `price` ไม่ใช่ pixel)
- บนมือถือ: แตะเลือกเครื่องมือ → แตะจุดที่ 1 → แตะจุดที่ 2 (ไม่ใช้ drag เพราะชนกับ pan)
- มีแว่นขยาย (magnifier) ตอนวางจุด เพราะนิ้วบังกราฟ

### 4.4 Watchlist
- [x] รายการ symbol + ราคาสด + % 24h (สีเขียว/แดง)
- [x] เพิ่ม/ลบ/ลากเรียงลำดับ
- [ ] Mini sparkline (optional — ยังไม่ทำ)
- [x] แตะ = เปิดกราฟ symbol นั้น
- [x] Symbol search (ค้นจาก `GET /api/v3/exchangeInfo`, cache ไว้ใน localStorage 24 ชม.)

### 4.5 Alerts (ระบบแจ้งเตือน)

**ประเภท**
| ประเภท (`type`) | ตัวอย่าง | Phase |
|---|---|---|
| `price` | NVDA ข้ามขึ้น > $150 / ข้ามลง < $120 | 4 |
| `hline` | ราคาแตะเส้นแนวนอนที่วาดไว้ (ลากเส้น = ราคาใน alert ขยับตาม) | 4 |
| `avg_cost` | ลง −10% / ขึ้น +20% จากทุนเฉลี่ยของหุ้นที่ถือ | 4.5 |
| `day_change` | วันนี้ขึ้น/ลงเกิน x% (เทียบราคาปิดวันก่อน / 24h สำหรับ crypto) | 6.5 |
| `trailing` | ราคาลงจากจุดสูงสุดตั้งแต่ตั้ง alert เกิน x% | 6.5 |
| `indicator` | RSI < 30 / > 70, EMA เส้นเร็วตัดเส้นช้า — เช็คตอนแท่งปิด, timeframe ≥ 15m | 6.5 |
| `portfolio` | กำไร/ขาดทุนรวมทั้งพอร์ตเกิน x | 6.5 |
| `market` | ตลาด US เปิด (เตือนล่วงหน้า x นาทีได้) | 6.5 |

**ตั้งค่าแต่ละ alert**
- symbol, เงื่อนไข, ค่า (`params` jsonb), timeframe (เฉพาะ indicator)
- `repeat`: `once` (แจ้งแล้วปิดตัวเอง) / `every` (แจ้งซ้ำได้ โดยเว้นอย่างน้อย `cooldown_min` นาที)
- วันหมดอายุ (optional), หมายเหตุ (เช่น "ถึงแล้วขายครึ่งหนึ่ง")
- หุ้น US: `market_hours_only` (default true) หรือรวม pre/after-hours

**ช่องทาง**
- Phase 4: in-app toast + vibrate + เสียง (ตอนแอปเปิด)
- Phase 6: **Web Push** (ตอนปิดแอป/ล็อกจอ) + ประวัติการแจ้งเตือนในแอป (`alert_events`)
- ช่วงห้ามรบกวน เช่น 23:00–07:00 (Phase 6.5): ไม่ส่ง push แต่ยังบันทึกประวัติ

**การตรวจจับ**
- แอปเปิด: เช็คจากราคา WebSocket ทุก tick → แจ้งทันที
- แอปปิด: Edge Function `check-alerts` ทุก 1 นาที (pg_cron)
  - ดึงราคาครั้งเดียวต่อ symbol ที่มี alert active (crypto: `data-api.binance.vision`, หุ้น US: Alpaca key ใน Supabase Secrets)
  - ตรวจ "ข้ามเส้น" โดยเทียบ `last_price` รอบก่อนกับราคาปัจจุบัน (ไม่ต้องตรงเป๊ะ)
  - หุ้น US ข้ามรอบเมื่อตลาดปิด (ตาม `market_hours_only`)
  - indicator: ดึงแท่งเฉพาะตอนแท่งปิด คำนวณด้วยโค้ด indicator ชุดเดียวกับ frontend (แชร์ไฟล์ pure function)
  - ข้อจำกัด: ช้าสุด ~1 นาที, ราคาที่พุ่งแล้วกลับภายใน 1 นาทีอาจหลุด — บอกผู้ใช้ในหน้า Alerts
- กันแจ้งซ้ำ: ใครเจอก่อน (เครื่องหรือ server) อัปเดต `last_triggered_at` + insert `alert_events` ใน transaction เดียว อีกฝั่งเห็นแล้วไม่ส่งซ้ำ

**UX**
- กดค้างบนกราฟ → "ตั้งแจ้งเตือนที่ราคานี้"
- แตะเส้นแนวนอน → "แจ้งเมื่อแตะ"
- หน้าพอร์ต → "ตั้งจุดตัดขาดทุน / ทำกำไร" (ใส่ % จากทุนเฉลี่ยให้)
- หน้า Alerts: แท็บ ใช้งานอยู่ / แจ้งแล้ว / ประวัติ · ปัดเพื่อลบ · แตะเพื่อแก้หรือหยุดชั่วคราว
- alert แสดงบนกราฟเป็นเส้นประ + ไอคอน 🔔

**Web Push**
- ขอ permission **หลังผู้ใช้ตั้ง alert ครั้งแรก** ไม่ถามตอนเปิดแอป
- iOS ต้อง Add to Home Screen ก่อน (iOS 16.4+) → ถ้ายังไม่ติดตั้ง แสดงวิธีติดตั้ง
- ปุ่ม "ทดสอบแจ้งเตือน" ใน Settings
- รองรับหลายเครื่อง (`push_subscriptions`), ลบ subscription ที่ได้ 404/410 อัตโนมัติ
- VAPID private key อยู่ใน Supabase Secrets เท่านั้น

### 4.6 Layout / Settings
- [x] จำ symbol, timeframe, indicators ล่าสุด (persist)
- [x] ตั้งค่า timezone (default Asia/Bangkok)
- [x] สีแท่งเทียน custom
- [x] ช่องกรอก Alpaca API key/secret (เก็บในเครื่องเท่านั้น) + ปุ่มทดสอบการเชื่อมต่อ
- [x] ปุ่มทดสอบแจ้งเตือน, ช่วงห้ามรบกวน, เปิด/ปิดหุ้นที่ถือใน watchlist


### 4.7 Portfolio — บันทึกรายการซื้อขาย
แอปไม่เชื่อมกับโบรก → ผู้ใช้บันทึกรายการเอง แอปคำนวณพอร์ตจากรายการทั้งหมด (transaction log เป็นข้อมูลจริงเพียงแหล่งเดียว)

**ข้อมูลแต่ละรายการ** (ดู type `Trade`)
| ช่อง | หมายเหตุ |
|---|---|
| symbol | เลือกจาก search (`US:NVDA`, `BINANCE:BTCUSDT`) |
| type | `buy` / `sell` / `dividend` / `split` / `fee` |
| วันที่ (+เวลา optional) | ย้อนหลังได้ |
| qty | รองรับเศษหุ้น (เก็บ numeric ไม่ใช้ float ในฐานข้อมูล) |
| price | ราคาต่อหุ้น (USD สำหรับหุ้น US) |
| fee | บวกเข้าทุนตอนซื้อ, หักออกจากเงินที่ได้ตอนขาย |
| tax | ภาษีหัก ณ ที่จ่าย (ใช้กับ dividend) |
| fxRate | THB ต่อ 1 USD ณ วันนั้น — ดึงให้อัตโนมัติ แก้เองได้ (Phase 6.5) |
| account | ชื่อบัญชี/โบรก (มีหลายบัญชีได้) |
| note, tags | เหตุผล / กลยุทธ์ |

**การกรอก**
- "เพิ่มหุ้นที่ถืออยู่" (ทางลัดตอนเริ่ม): กรอกจำนวน + ทุนเฉลี่ย → บันทึกเป็น `buy` ตั้งต้น 1 รายการ (`source: 'opening'`)
- ปุ่ม ซื้อ / ขาย ในหน้ากราฟ: เติม symbol + ราคาล่าสุดให้
- เลือกวันย้อนหลัง → เติมราคาปิดวันนั้นให้ (แก้ได้)
- validate: ขายเกินจำนวนที่ถือ ณ วันนั้นไม่ได้, qty/price > 0
- แก้ไข / ลบ (ต้องยืนยัน) / คัดลอกรายการ → คำนวณพอร์ตใหม่ทันที
- ฟอร์มเป็น bottom sheet, ช่องตัวเลขใช้ `inputmode="decimal"`

**ระบบคำนวณ** (`src/lib/portfolio/`, pure functions, เขียน test ก่อน)
- เรียงรายการตามวันที่ (+ลำดับที่บันทึก) แล้วคำนวณใหม่ทั้งหมดทุกครั้ง → แก้รายการย้อนหลังได้ไม่เพี้ยน
- ทุนเฉลี่ย (average cost): ซื้อ → ทุนรวม += qty×price + fee · ขาย → จำนวนลด, ทุนเฉลี่ยต่อหุ้นเท่าเดิม
- กำไรขายแล้ว (realized) = (ราคาขาย − ทุนเฉลี่ย) × qty − fee
- กำไรยังไม่ขาย (unrealized) = (ราคาล่าสุด − ทุนเฉลี่ย) × จำนวนที่ถือ
- `split` (เช่น 10:1): จำนวน ×10, ทุนต่อหุ้น ÷10, ทุนรวมเท่าเดิม · marker บนกราฟปรับตาม
- `dividend`: เป็นรายได้ ไม่ลดทุน · แสดงก่อน/หลังหักภาษี
- ขายหมดแล้วซื้อใหม่ = เริ่มทุนเฉลี่ยรอบใหม่
- ปัดเศษเฉพาะตอนแสดงผล ไม่ปัดระหว่างคำนวณ
- test ต้องครอบคลุม: ซื้อหลายครั้ง, ขายบางส่วน, ขายหมดแล้วซื้อใหม่, เศษหุ้น, fee, split, dividend, แก้รายการย้อนหลัง, ขายเกิน

**เงินบาท** (Phase 6.5)
- ตัวเลขหลักเป็น USD + แสดง THB คู่กัน
- แยกกำไรเป็น: กำไรจากราคาหุ้น และ กำไร/ขาดทุนจากค่าเงิน

**หน้าจอ**
- หน้าพอร์ต: มูลค่ารวม, กำไรวันนี้, กำไรรวม + รายการหุ้นที่ถือ (เรียงตามมูลค่า / % กำไร)
- หน้าหุ้นรายตัว: ทุนเฉลี่ย, จำนวน, ประวัติซื้อขาย, ปันผลรวม, ปุ่มตั้ง alert จากทุน
- ประวัติทั้งหมด: กรองตาม symbol / type / ช่วงวันที่ / บัญชี
- บนกราฟ: marker ▲ ซื้อ / ▼ ขาย + เส้นทุนเฉลี่ย (ซ่อนได้)
- สรุปรายปี (Phase 6.5): realized + ปันผล แยกตามปี (ข้อมูลประกอบเรื่องภาษีเงินได้จากต่างประเทศ — แสดงข้อความว่าไม่ใช่คำแนะนำด้านภาษี)
- กราฟวงกลมสัดส่วนพอร์ต (Phase 6.5)

**เชื่อมส่วนอื่น**
- หุ้นที่ถืออยู่ขึ้นใน watchlist อัตโนมัติ (ปิดได้ใน Settings)
- alert `avg_cost` (หัวข้อ 4.5)

**การเก็บข้อมูล**
- Phase 4.5: localStorage (ใช้ offline ได้)
- Phase 5: sync ตาราง `trades` — แต่ละแถวมี `updated_at`, ชนกันใช้อันที่แก้ล่าสุด, ลบแบบ soft delete (`deleted_at`) กู้คืนได้
- Phase 6.5: export / import CSV (ผู้ใช้จับคู่คอลัมน์เอง, จำ mapping, preview ก่อนบันทึก, กันรายการซ้ำ)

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
│   │   ├── portfolio/            # หน้าพอร์ต, ฟอร์มซื้อขาย, ประวัติ
│   │   └── search/SymbolSearch.tsx
│   ├── lib/
│   │   ├── data/
│   │   │   ├── DataProvider.ts       # interface
│   │   │   ├── binance.ts            # REST + WS implementation
│   │   │   └── ws.ts                 # reconnecting websocket helper
│   │   ├── indicators/
│   │   │   ├── sma.ts  ema.ts  rsi.ts  macd.ts  bb.ts  vwap.ts  stochRsi.ts
│   │   │   └── __tests__/
│   │   ├── portfolio/            # คำนวณพอร์ต (pure) + __tests__/
│   │   ├── alerts/               # ตรวจเงื่อนไข alert (pure, ใช้ร่วมกับ Edge Function)
│   │   ├── fx.ts                 # FxProvider (Phase 6.5)
│   │   ├── heikinAshi.ts
│   │   └── supabase.ts               # Phase 5
│   ├── store/
│   │   ├── chartStore.ts             # symbol, tf, chartType, indicators
│   │   ├── drawingStore.ts
│   │   ├── watchlistStore.ts
│   │   ├── alertStore.ts
│   │   └── portfolioStore.ts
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
  type: 'price' | 'hline' | 'avg_cost' | 'day_change' | 'trailing' | 'indicator' | 'portfolio' | 'market';
  params: Record<string, unknown>;     // เช่น { direction: 'up', price: 150 } / { pct: -10 } / { indicator: 'rsi', below: 30, tf: '1h' }
  repeat: 'once' | 'every'; cooldownMin?: number;
  marketHoursOnly?: boolean; expiresAt?: number;
  active: boolean; note?: string;
  drawingId?: string;                  // ผูกกับเส้น hline
  lastTriggeredAt?: number;
}

interface Trade {
  id: string; symbol: string;            // เช่น 'US:NVDA'
  type: 'buy' | 'sell' | 'dividend' | 'split' | 'fee';
  date: string; time?: string;           // YYYY-MM-DD, HH:mm
  qty: number; price: number;            // split: qty = อัตราส่วน (เช่น 10), price = 0
  fee: number; tax?: number;             // tax = ภาษีหัก ณ ที่จ่ายของปันผล
  fxRate?: number;                       // THB ต่อ 1 USD
  account?: string; note?: string; tags?: string[];
  source: 'manual' | 'opening' | 'csv';
  updatedAt: number; deletedAt?: number;
}

interface Holding {                      // คำนวณจาก Trade[] ไม่เก็บลงฐานข้อมูล
  symbol: string; qty: number; avgCost: number; totalCost: number;
  realizedPnl: number; dividends: number;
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
  symbol text,                           -- null ได้สำหรับ type 'portfolio' / 'market'
  type text not null check (type in ('price','hline','avg_cost','day_change','trailing','indicator','portfolio','market')),
  params jsonb not null default '{}',
  repeat text not null default 'once' check (repeat in ('once','every')),
  cooldown_min int default 30,
  market_hours_only boolean default true,
  expires_at timestamptz,
  active boolean default true,
  note text,
  drawing_id uuid,
  last_price numeric,                    -- ใช้ตรวจการข้ามราคา
  peak_price numeric,                    -- ใช้กับ trailing
  last_triggered_at timestamptz,
  updated_at timestamptz default now()
);

create table alert_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users not null,
  alert_id uuid references alerts on delete set null,
  symbol text,
  message text not null,
  price numeric,
  source text check (source in ('client','server')),
  push_sent boolean default false,
  created_at timestamptz default now()
);

create table push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users not null,
  subscription jsonb not null,
  user_agent text,
  created_at timestamptz default now()
);

create table trades (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users not null,
  symbol text not null,
  type text not null check (type in ('buy','sell','dividend','split','fee')),
  trade_date date not null,
  trade_time time,
  qty numeric not null default 0,
  price numeric not null default 0,
  fee numeric not null default 0,
  tax numeric,
  fx_rate numeric,
  account text,
  note text,
  tags text[],
  source text not null default 'manual' check (source in ('manual','opening','csv')),
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  deleted_at timestamptz
);

create table user_settings (
  user_id uuid references auth.users primary key,
  quiet_start time,                      -- ช่วงห้ามรบกวน (เวลาตาม timezone)
  quiet_end time,
  timezone text default 'Asia/Bangkok',
  holdings_in_watchlist boolean default true,
  updated_at timestamptz default now()
);
```
- เปิด **RLS** ทุกตาราง: `user_id = auth.uid()` ครบ select/insert/update/delete
- Edge Function `check-alerts`: รันทุก 1 นาที (pg_cron) — รายละเอียดในหัวข้อ 4.5
- เก็บ VAPID private key และ Alpaca key ฝั่ง server ใน Supabase Secrets เท่านั้น ห้าม commit
- ทุกการเปลี่ยน schema เป็นไฟล์ migration ใหม่ใน `supabase/migrations/` และรันซ้ำได้ (`if not exists`)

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

### Phase 3.5 — หุ้น US (Alpaca)
- `AlpacaProvider` (REST + WS + assets search) ตามหัวข้อ 3.5
- Settings: กรอก key + ทดสอบการเชื่อมต่อ, ไม่มี key = ซ่อนหุ้น US และบอกวิธีสมัคร
- Search รวม crypto + หุ้น US, watchlist ผสมกันได้
- สถานะตลาดบน header, % เทียบราคาปิดวันก่อน
- ✅ Done เมื่อ: เปิดกราฟ AAPL บนมือถือ เห็นแท่งขยับช่วงตลาดเปิด, ตลาดปิดแล้วขึ้นสถานะถูกต้อง

### Phase 4 — Drawing Tools + In-app Alerts
- HLine, TrendLine, Rect, Fib ด้วย Series Primitives
- Tap-tap placement + magnifier
- Alert `price` + `hline` แบบ in-app (toast + vibrate + เสียง), สร้างจากกดค้างบนกราฟ / แตะเส้น
- หน้า Alerts (ใช้งานอยู่ / แจ้งแล้ว), เส้นประ 🔔 บนกราฟ
- logic ตรวจเงื่อนไขอยู่ใน `src/lib/alerts/` (pure + test)
- ✅ Done เมื่อ: วาดเส้นบนมือถือได้แม่นโดยไม่ชนกับ pan, ราคาข้ามเส้นแล้วแจ้งในแอป

### Phase 4.5 — Portfolio (บันทึกซื้อขาย รอบแรก)
- เขียน test ของ `src/lib/portfolio/` ก่อน (ยกเว้น split/dividend ไว้ 6.5)
- "เพิ่มหุ้นที่ถืออยู่", ฟอร์มซื้อ/ขาย, แก้/ลบ/คัดลอก, validate ขายเกิน
- หน้าพอร์ต, หน้าหุ้นรายตัว, ประวัติ + ตัวกรอง
- marker ซื้อ/ขาย + เส้นทุนเฉลี่ยบนกราฟ
- alert `avg_cost` (in-app)
- เก็บใน localStorage (sync ใน Phase 5)
- ✅ Done เมื่อ: กรอกซื้อ 3 ครั้ง ขาย 1 ครั้ง แล้วทุนเฉลี่ย / จำนวน / กำไรขายแล้ว ตรงกับที่คำนวณมือ

### Phase 5 — PWA + Supabase Sync + Deploy
- vite-plugin-pwa (manifest, icons, offline shell)
- Supabase Auth (magic link / Google)
- Sync watchlist / drawings / alerts / trades
- GitHub Actions deploy ไป GitHub Pages
- ✅ Done เมื่อ: Add to Home Screen ได้, login แล้วข้อมูลตามไปทุกเครื่อง

### Phase 6 — Background Push Alerts
- ตาราง alerts (ฉบับเต็ม), alert_events, push_subscriptions, user_settings
- Edge Function `check-alerts` + pg_cron ทุก 1 นาที (crypto: data-api.binance.vision, หุ้น US: Alpaca — เฉพาะเวลาตลาดเปิด)
- Web Push (VAPID) + service worker รับ push, ขอ permission หลังตั้ง alert แรก, ปุ่มทดสอบ
- กันแจ้งซ้ำระหว่างเครื่องกับ server, แท็บประวัติการแจ้งเตือน
- ✅ Done เมื่อ: ล็อกจอแล้วยังได้แจ้งเตือนเมื่อราคาแตะ และไม่ได้แจ้งซ้ำตอนเปิดแอปกลับมา

### Phase 6.5 — Portfolio + Alerts รอบถัดไป
- Trade: `split`, `dividend` + ภาษีหัก ณ ที่จ่าย, `fee`
- เงินบาท: FxProvider, เรตย้อนหลังอัตโนมัติ, แยกกำไรหุ้น / กำไรค่าเงิน
- สรุปรายปี, กราฟวงกลมสัดส่วนพอร์ต
- import / export CSV
- Alert: `day_change`, `trailing`, `indicator`, `portfolio`, `market`, ช่วงห้ามรบกวน
- ✅ Done เมื่อ: บันทึก split 10:1 แล้วจำนวน/ทุนถูกต้อง, export แล้ว import กลับได้ครบไม่ซ้ำ, alert RSI แจ้งตอนแท่งปิด

### Backlog (ทีหลัง)
- Multi-chart layout (2–4 กราฟ) สำหรับแท็บเล็ต
- Replay mode (เล่นแท่งย้อนหลัง)
- Volume Profile
- Data provider อื่น: Bybit, OKX, หุ้นไทย (Settrade Open API), forex
- Preset import CSV ของโบรกที่ใช้ (เมื่อได้ไฟล์ตัวอย่าง)
- คิดทุนแบบ FIFO เป็นตัวเลือก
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
