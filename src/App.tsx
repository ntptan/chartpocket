import { useAutoDcaDone } from './components/portfolio/Dca';
import { useEffect, useMemo } from 'react';
import { Header } from './components/layout/Header';
import { TimeframeBar } from './components/layout/TimeframeBar';
import { BottomNav } from './components/layout/BottomNav';
import { Toasts } from './components/layout/Toasts';
import { ChartView } from './components/chart/ChartView';
import { SearchSheet } from './components/search/SymbolSearch';
import { ChartTypeSheet, IndicatorsSheet } from './components/indicators/IndicatorsSheet';
import { DrawSheet } from './components/chart/drawings/DrawSheet';
import { MarketsPage } from './components/markets/MarketsPage';
import { AlertsPage } from './components/alerts/AlertsSheet';
import { PortfolioPage } from './components/portfolio/PortfolioSheet';
import { SettingsPage } from './components/settings/SettingsSheet';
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
  const tab = useUi((s) => s.tab);
  const theme = useSettings((s) => s.theme);
  useLiveQuotes();

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    // theme-color is NOT changed at runtime (ET Works doesn't either): on iOS 26 home-screen
    // apps a runtime change reserves a status-bar-high band at the bottom of the screen
  }, [theme]);

  useEffect(() => startSync(), []);
  useAutoDcaDone();

  // open a symbol from a notification tap (#symbol=US:AAPL or SW message)
  useEffect(() => {
    const fromHash = () => {
      const m = location.hash.match(/symbol=([^&]+)/);
      const d = location.hash.match(/dca=([^&]+)/);
      if (m) useUi.getState().showChart(decodeURIComponent(m[1]));
      else if (d) useUi.getState().open('portfolio', { dca: decodeURIComponent(d[1]) });
      if (m || d) history.replaceState(null, '', location.pathname + location.search);
    };
    fromHash();
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === 'OPEN_SYMBOL' && e.data.symbol) useUi.getState().showChart(e.data.symbol);
      if (e.data?.type === 'OPEN_DCA' && e.data.id) useUi.getState().open('portfolio', { dca: e.data.id });
    };
    navigator.serviceWorker?.addEventListener('message', onMsg);
    window.addEventListener('hashchange', fromHash);
    return () => {
      navigator.serviceWorker?.removeEventListener('message', onMsg);
      window.removeEventListener('hashchange', fromHash);
    };
  }, []);

  return (
    <div className="app">
      <main className="relative flex min-h-0 flex-1 flex-col">
        {/* the chart stays mounted so switching sections is instant */}
        <Header />
        <ChartView />
        <TimeframeBar />
        {tab === 'markets' && <MarketsPage />}
        {tab === 'portfolio' && <PortfolioPage />}
        {tab === 'alerts' && <AlertsPage />}
        {tab === 'settings' && <SettingsPage />}
      </main>
      <BottomNav />
      {sheet === 'search' && <SearchSheet />}
      {sheet === 'chartType' && <ChartTypeSheet />}
      {sheet === 'indicators' && <IndicatorsSheet />}
      {sheet === 'draw' && <DrawSheet />}
      <UpdateBanner />
      <Toasts />
    </div>
  );
}
