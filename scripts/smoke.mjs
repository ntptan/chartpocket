// Smoke test of the built app (CI runs it before every deploy): opens every section, the trade form,
// the chart and its sheets on a phone and a computer screen, with all network mocked.
// Fails on any uncaught error or error screen.  Usage: vite preview, then `node scripts/smoke.mjs [url]`
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const URL0 = process.argv[2] || 'http://localhost:4173/chartpocket/';
const NOW = Math.floor(Date.now() / 1000);
const SEC = { '1m': 60, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400, '1w': 604800, '1M': 2592000 };
const px = (t) => 60000 * (1 + 0.25 * Math.sin((NOW - t) / 86400 / 9 + 1.2));

function klines(iv, end, limit) {
  const s = SEC[iv] || 3600;
  const last = Math.floor((end ?? NOW) / s) * s;
  return Array.from({ length: limit }, (_, k) => {
    const t = last - (limit - 1 - k) * s;
    const a = px(t - s), c = px(t);
    return [t * 1000, a.toFixed(2), (Math.max(a, c) * 1.003).toFixed(2), (Math.min(a, c) * 0.997).toFixed(2), c.toFixed(2), '100', t * 1000 + s * 1000 - 1, '0', 0, '0', '0', '0'];
  });
}

async function mock(ctx) {
  await ctx.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, (r) => {
    const u = new URL(r.request().url());
    if (/binance/.test(u.host)) {
      if (u.pathname.includes('klines')) {
        const e = u.searchParams.get('endTime');
        return r.fulfill({ json: klines(u.searchParams.get('interval'), e ? Number(e) / 1000 : null, Math.min(1000, Number(u.searchParams.get('limit') || 500))) });
      }
      if (u.pathname.includes('ticker/24hr')) {
        const syms = JSON.parse(u.searchParams.get('symbols') || '["BTCUSDT"]');
        return r.fulfill({ json: syms.map((symbol) => ({ symbol, lastPrice: '60000', priceChangePercent: '1.2', openPrice: '59000', highPrice: '61000', lowPrice: '58000', volume: '10', quoteVolume: '600000' })) });
      }
      if (u.pathname.includes('exchangeInfo')) return r.fulfill({ json: { symbols: [{ symbol: 'BTCUSDT', baseAsset: 'BTC', quoteAsset: 'USDT', status: 'TRADING' }] } });
      return r.fulfill({ json: { symbol: 'BTCUSDT', price: '60000' } });
    }
    if (u.pathname.includes('functions/v1/us-data')) {
      const fn = u.searchParams.get('fn');
      if (fn === 'candles') return r.fulfill({ json: klines('1d', null, 200).map((a) => ({ time: a[0] / 1000, open: +a[1] / 300, high: +a[2] / 300, low: +a[3] / 300, close: +a[4] / 300, volume: 1000 })) });
      if (fn === 'fx') return r.fulfill({ json: { rate: 34.2 } });
      if (fn === 'quotes') return r.fulfill({ json: (u.searchParams.get('s') || '').split(',').map((symbol) => ({ symbol, price: 57300, ref: 57050, time: NOW })) });
      return r.fulfill({ json: [] });
    }
    if (u.host.includes('alternative.me')) return r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { data: [{ value: '40', value_classification: 'Fear', timestamp: String(NOW) }] } });
    if (u.host.includes('frankfurter')) return r.fulfill({ json: { rates: { THB: 34.2 } } });
    return r.abort(); // supabase auth etc.: the app must cope offline
  });
  await ctx.routeWebSocket(/.*/, () => {});
}

const day = (k) => new Date(Date.now() + k * 864e5).toISOString().slice(0, 10);
const trade = (id, symbol, type, d, qty, price) => ({ id, symbol, type, date: day(d), qty, price, fee: 0, tags: [], source: 'manual', createdAt: 1, updatedAt: 1 });
const TRADES = [trade('a', 'BINANCE:BTCUSDT', 'buy', -60, 0.1, 50000), trade('b', 'US:NVDA', 'buy', -30, 5, 150), trade('c', 'BINANCE:BTCUSDT', 'sell', -10, 0.02, 58000), trade('d', 'GOLD:ทองคำแท่ง', 'buy', -20, 1, 55000)];

async function run(browser, name, opts) {
  const ctx = await browser.newContext(opts);
  await mock(ctx);
  await ctx.addInitScript((t) => {
    if (!localStorage.getItem('cp-portfolio')) localStorage.setItem('cp-portfolio', JSON.stringify({ state: { trades: t, csvMapping: {} }, version: 1 }));
  }, TRADES);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const step = async (label, fn) => {
    try {
      await fn();
      // an error screen (ErrorBoundary) counts as a failure too
      if (await page.getByText(/เกิดข้อผิดพลาด/).count()) throw new Error('error screen shown');
    } catch (e) {
      errors.push(`${label}: ${e.message.split('\n')[0]}`);
    }
  };
  const nav = (label) => page.getByRole('button', { name: label, exact: true }).last().click();
  const closeSheet = async () => {
    await page.getByRole('button', { name: 'ปิด', exact: true }).last().click();
    await page.waitForTimeout(300);
  };

  await step('open', async () => {
    await page.goto(URL0);
    await page.getByText(/ตัวที่ถืออยู่/).first().waitFor({ timeout: 15000 });
  });
  for (const t of ['ถืออยู่', 'เติบโต', 'วางแผน', 'สถิติ', 'ประวัติ']) {
    await step(`portfolio tab ${t}`, async () => {
      const tab = page.getByRole('tab', { name: t, exact: true });
      if (!(await tab.count())) return; // เติบโต is phone-only
      await tab.click();
      await page.waitForTimeout(400);
    });
  }
  for (const a of ['ซื้อ', 'ขาย']) {
    await step(`trade form ${a}`, async () => {
      await page.getByRole('tab', { name: 'ถืออยู่', exact: true }).click();
      await page.getByRole('button', { name: a, exact: true }).first().click();
      await page.getByRole('dialog').getByText(/BTCUSDT/).first().click();
      await page.getByRole('dialog').getByText(/ราคา/).first().waitFor();
      await closeSheet();
    });
  }
  for (const t of ['ตลาด', 'แจ้งเตือน', 'ตั้งค่า']) {
    await step(`section ${t}`, async () => {
      await nav(t);
      await page.waitForTimeout(800);
    });
  }
  await step('chart', async () => {
    await nav('กราฟ');
    await page.locator('.chart-host canvas').first().waitFor({ timeout: 15000 });
    await page.waitForTimeout(1000);
  });
  if (name === 'phone') {
    for (const t of ['อินดิเคเตอร์', 'วาดเส้น']) {
      await step(`chart sheet ${t}`, async () => {
        await page.getByRole('button', { name: t }).first().click();
        await page.getByRole('dialog').waitFor();
        await page.waitForTimeout(400);
        await closeSheet();
      });
    }
  }
  await step('back to portfolio', async () => {
    await nav('พอร์ต');
    await page.getByText(/ตัวที่ถืออยู่/).first().waitFor();
  });
  await ctx.close();
  return errors.map((e) => `[${name}] ${e}`);
}

const browser = await chromium.launch();
const errors = [
  ...(await run(browser, 'phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })),
  ...(await run(browser, 'computer', { viewport: { width: 1440, height: 900 } })),
];
await browser.close();
if (errors.length) {
  console.error(`smoke: ${errors.length} problem(s)\n` + errors.join('\n'));
  process.exit(1);
}
console.log('smoke: ok');
