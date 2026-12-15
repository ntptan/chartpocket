import { useEffect, useMemo } from 'react';
import { Header } from './components/layout/Header';
import { TimeframeBar } from './components/layout/TimeframeBar';
import { BottomNav } from './components/layout/BottomNav';
import { Toasts } from './components/layout/Toasts';
import { ChartView } from './components/chart/ChartView';
import { SearchSheet } from './components/search/SymbolSearch';
import { ChartTypeSheet, IndicatorsSheet } from './components/indicators/IndicatorsSheet';
import { DrawSheet } from './components/chart/drawings/DrawSheet';
import { WatchlistSheet } from './components/watchlist/WatchlistSheet';
import { AlertsSheet } from './components/alerts/AlertsSheet';
import { PortfolioSheet } from './components/portfolio/PortfolioSheet';
import { SettingsSheet } from './components/settings/SettingsSheet';
import { UpdateBanner } from './components/layout/UpdateBanner';
import { useUi } from './store/uiStore';
import { useSettings } from './store/settingsStore';
import { useWatchlist } from './store/watchlistStore';
import { useAlerts } from './store/alertStore';
import { usePortfolio } from './store/portfolioStore';
import { useChart } from './store/chartStore';
import { subscribeQuotesMixed } from './lib/data/providers';
import { checkTimers, onQuote } from './lib/alertEngine';
import { startSync } from './lib/sync';
import { computePortfolio } from './lib/portfolio';

/** Keeps live quotes flowing for every symbol the app cares about and runs in-app alerts. */
function useLiveQuotes() {
  const wl = useWatchlist((s) => s.symbols);
  const alerts = useAlerts((s) => s.alerts);
  const trades = usePortfolio((s) => s.trades);
  const chartSymbol = useChart((s) => s.symbol);
  const alpacaKey = useSettings((s) => s.alpacaKey);
  const binanceWs = useSettings((s) => s.binanceWs);

  const symbols = useMemo(() => {
    const set = new Set<string>(wl);
    set.add(chartSymbol);
    for (const a of alerts) if (a.symbol && a.active && !a.deletedAt) set.add(a.symbol);
    for (const h of Object.values(computePortfolio(trades).holdings)) if (h.qty > 0) set.add(h.symbol);
    return [...set].sort();
  }, [wl, alerts, trades, chartSymbol]);
  const key = symbols.join(',');

  useEffect(() => {
    const setQuote = useUi.getState().setQuote;
    return subscribeQuotesMixed(symbols, (q) => {
      setQuote(q);
      onQuote(q);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, alpacaKey, binanceWs]);

  useEffect(() => {
    const iv = setInterval(checkTimers, 30_000);
    return () => clearInterval(iv);
  }, []);
}

export default function App() {
  const sheet = useUi((s) => s.sheet);
  const theme = useSettings((s) => s.theme);
  useLiveQuotes();

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0f1115' : '#ffffff');
  }, [theme]);

  useEffect(() => startSync(), []);

  // open a symbol from a notification tap (#symbol=US:AAPL or SW message)
  useEffect(() => {
    const fromHash = () => {
      const m = location.hash.match(/symbol=([^&]+)/);
      if (m) {
        useChart.getState().setSymbol(decodeURIComponent(m[1]));
        history.replaceState(null, '', location.pathname + location.search);
      }
    };
    fromHash();
    const onMsg = (e: MessageEvent) => e.data?.type === 'OPEN_SYMBOL' && e.data.symbol && useChart.getState().setSymbol(e.data.symbol);
    navigator.serviceWorker?.addEventListener('message', onMsg);
    window.addEventListener('hashchange', fromHash);
    return () => {
      navigator.serviceWorker?.removeEventListener('message', onMsg);
      window.removeEventListener('hashchange', fromHash);
    };
  }, []);

  return (
    <div className="app">
      <Header />
      <ChartView />
      <TimeframeBar />
      <BottomNav />
      {sheet === 'search' && <SearchSheet />}
      {sheet === 'chartType' && <ChartTypeSheet />}
      {sheet === 'indicators' && <IndicatorsSheet />}
      {sheet === 'draw' && <DrawSheet />}
      {sheet === 'watchlist' && <WatchlistSheet />}
      {sheet === 'alerts' && <AlertsSheet />}
      {sheet === 'portfolio' && <PortfolioSheet />}
      {sheet === 'settings' && <SettingsSheet />}
      <UpdateBanner />
      <Toasts />
    </div>
  );
}
