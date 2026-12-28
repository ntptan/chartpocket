import { useAutoDcaDone } from './components/portfolio/Dca';
import { autoBitkub } from './components/settings/BitkubSync';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { lazyNamed } from './lib/lazy';
import { ErrorBoundary } from './components/layout/ErrorBoundary';
import { SideNav } from './components/layout/SideNav';
import { DeskToolbar, toggleFullscreen } from './components/layout/DeskToolbar';
import { chartCtl } from './components/chart/chartCtl';
import { useLast } from './components/chart/chartState';
import { BottomSheet } from './components/layout/BottomSheet';
import { shortcutFor, SHORTCUT_HELP } from './lib/shortcuts';
import { useDrawings } from './store/drawingStore';
import { TIMEFRAMES } from './types';
import { Header } from './components/layout/Header';
import { TimeframeBar } from './components/layout/TimeframeBar';
import { BottomNav } from './components/layout/BottomNav';
import { Toasts } from './components/layout/Toasts';
import { useDesktop } from './lib/hooks/useDesktop';
import { SearchSheet } from './components/search/SymbolSearch';
import { PortfolioPage } from './components/portfolio/PortfolioSheet';
import { UpdateBanner } from './components/layout/UpdateBanner';
import { TABS, useUi } from './store/uiStore';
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

/** Keyboard shortcuts (mostly for the computer layout); nothing fires while typing in a field. */
function useShortcuts(onHelp: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const editable = !!t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
      // Alt+digit / Alt+letter types a symbol on a Mac keyboard: read the key from its position
      const key = e.altKey && /^Digit[1-9]$/.test(e.code) ? e.code.slice(5) : e.altKey && /^Key[A-Z]$/.test(e.code) ? e.code.slice(3).toLowerCase() : e.key;
      const sc = shortcutFor({ key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, shiftKey: e.shiftKey, editable });
      if (!sc) return;
      const ui = useUi.getState();
      const dr = useDrawings.getState();
      const onChart = ui.tab === 'chart';
      // an open sheet / dialog handles its own keys (Escape closes it)
      if (ui.sheet || document.querySelector('[role="dialog"],[role="alertdialog"]')) {
        if (sc.kind === 'search' && !editable) e.preventDefault();
        return;
      }
      switch (sc.kind) {
        case 'search':
          ui.open('search');
          break;
        case 'escape':
          if (dr.assist) dr.setAssist(null);
          else if (dr.tool) dr.setTool(null);
          else if (dr.selectedId) dr.select(null);
          else return;
          break;
        case 'delete': {
          if (!onChart || !dr.selectedId) return;
          useAlerts.getState().removeLinked(dr.selectedId);
          dr.remove(dr.selectedId);
          break;
        }
        case 'undo':
          if (!onChart) return;
          dr.undo(useChart.getState().symbol);
          break;
        case 'redo':
          if (!onChart) return;
          dr.redo(useChart.getState().symbol);
          break;
        case 'copy':
          // let the browser copy selected text when no line is selected
          if (!onChart || !dr.selectedId || window.getSelection()?.toString()) return;
          dr.copy(dr.selectedId);
          break;
        case 'paste':
          if (!onChart || !dr.clip) return;
          dr.paste(useChart.getState().symbol);
          break;
        case 'tf':
          if (!onChart || !TIMEFRAMES[sc.index]) return;
          useChart.getState().setTf(TIMEFRAMES[sc.index]);
          break;
        case 'tab':
          ui.goTab(TABS[sc.index]);
          break;
        case 'help':
          onHelp();
          break;
        case 'tool':
          if (!onChart) return;
          if (dr.hidden) dr.setHidden(false);
          dr.setTool(dr.tool === sc.tool ? null : sc.tool);
          break;
        case 'alert':
          if (!onChart) return;
          ui.open('alerts', { createPrice: useLast.getState().price ?? undefined });
          break;
        case 'fit':
          if (!onChart) return;
          chartCtl.fitAll();
          break;
        case 'fullscreen':
          toggleFullscreen();
          break;
        case 'snapshot':
          if (!onChart) return;
          chartCtl.snapshot();
          break;
      }
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onHelp]);
}

function ShortcutHelp({ onClose }: { onClose: () => void }) {
  return (
    <BottomSheet title="คีย์ลัด" onClose={onClose}>
      <ul className="divide-y divide-line">
        {SHORTCUT_HELP.map(([k, what]) => (
          <li key={k} className="flex items-center gap-4 py-2.5 text-sm">
            <kbd className="num min-w-[110px] shrink-0 font-mono text-[12px] font-semibold text-accent-ink">{k}</kbd>
            <span>{what}</span>
          </li>
        ))}
      </ul>
    </BottomSheet>
  );
}

// loaded on demand so the first page (portfolio) opens without parsing the chart library
const loadChart = () => import('./components/chart/ChartView');
const loadIndicators = () => import('./components/indicators/IndicatorsSheet');
const loadMarkets = () => import('./components/markets/MarketsPage');
const loadAlerts = () => import('./components/alerts/AlertsSheet');
const loadSettings = () => import('./components/settings/SettingsSheet');
const ChartView = lazyNamed(loadChart, 'ChartView');
const MiniChart = lazyNamed(() => import('./components/chart/MiniChart'), 'MiniChart');
const DrawRail = lazyNamed(() => import('./components/chart/DrawRail'), 'DrawRail');
const RightDock = lazyNamed(() => import('./components/chart/RightDock'), 'RightDock');
const DeskBottomBar = lazyNamed(() => import('./components/layout/DeskBottomBar'), 'DeskBottomBar');
const IndicatorsSheet = lazyNamed(loadIndicators, 'IndicatorsSheet');
const ChartTypeSheet = lazyNamed(loadIndicators, 'ChartTypeSheet');
const DrawSheet = lazyNamed(() => import('./components/chart/drawings/DrawSheet'), 'DrawSheet');
const MarketsPage = lazyNamed(loadMarkets, 'MarketsPage');
const AlertsPage = lazyNamed(loadAlerts, 'AlertsPage');
const SettingsPage = lazyNamed(loadSettings, 'SettingsPage');

export default function App() {
  const sheet = useUi((s) => s.sheet);
  const tab = useUi((s) => s.tab);
  const theme = useSettings((s) => s.theme);
  const [help, setHelp] = useState(false);
  // computer: 2 or 4 charts side by side (only on the chart page)
  const desk = useDesktop();
  const layout = useSettings((s) => s.deskLayout);
  const multi = desk && tab === 'chart' && layout > 1;
  const showHelp = useMemo(() => () => setHelp(true), []);
  useLiveQuotes();
  useShortcuts(showHelp);
  // build the chart once the first page has painted (or right away when it is the first page)
  const [chartOn, setChartOn] = useState(tab === 'chart');
  useEffect(() => {
    if (tab === 'chart') return setChartOn(true);
    const t = setTimeout(() => {
      setChartOn(true);
      void loadMarkets().catch(() => {}); // warm the other sections so switching stays instant
      void loadAlerts().catch(() => {});
      void loadSettings().catch(() => {});
    }, 1200);
    return () => clearTimeout(t);
  }, [tab]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    // theme-color is NOT changed at runtime (ET Works doesn't either): on iOS 26 home-screen
    // apps a runtime change reserves a status-bar-high band at the bottom of the screen
  }, [theme]);

  useEffect(() => startSync(), []);
  // after the cloud sync had time to bring trades from other devices (their bk: tags stop duplicates)
  useEffect(() => {
    const t = setTimeout(() => void autoBitkub(), 20_000);
    return () => clearTimeout(t);
  }, []);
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
      <SideNav onHelp={showHelp} />
      <main className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        {/* the chart stays mounted so switching sections is instant */}
        <Header />
        <DeskToolbar />
        {/* isolate: the chart library's pane-resize handle has z-index 50 and would float above the pages;
            invisible on other sections: still mounted and sized, but not painted or hoverable behind the page */}
        <div className={`isolate flex min-h-0 flex-1 ${tab === 'chart' ? '' : 'invisible'}`}>
          {chartOn && (
            <ErrorBoundary place="chart">
              <Suspense fallback={null}>
                <DrawRail />
                <div className={multi ? `grid min-h-0 min-w-0 flex-1 gap-px bg-line ${layout === 4 ? 'grid-cols-2 grid-rows-2' : 'grid-cols-2'}` : 'flex min-h-0 min-w-0 flex-1'}>
                  <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-bg">
                    <ChartView />
                    <DeskBottomBar />
                  </div>
                  {multi && Array.from({ length: layout - 1 }, (_, i) => <MiniChart key={i} index={i} />)}
                </div>
                <RightDock />
              </Suspense>
            </ErrorBoundary>
          )}
        </div>
        <TimeframeBar />
        <ErrorBoundary key={tab} place={tab}>
          <Suspense fallback={null}>
            {tab === 'markets' && <MarketsPage />}
            {tab === 'portfolio' && <PortfolioPage />}
            {tab === 'alerts' && <AlertsPage />}
            {tab === 'settings' && <SettingsPage />}
          </Suspense>
        </ErrorBoundary>
      </main>
      <BottomNav />
      <ErrorBoundary key={sheet ?? ''} place={`sheet:${sheet}`}>
        <Suspense fallback={null}>
          {sheet === 'search' && <SearchSheet />}
          {sheet === 'chartType' && <ChartTypeSheet />}
          {sheet === 'indicators' && <IndicatorsSheet />}
          {sheet === 'draw' && <DrawSheet />}
        </Suspense>
      </ErrorBoundary>
      {help && <ShortcutHelp onClose={() => setHelp(false)} />}
      <UpdateBanner />
      <Toasts />
    </div>
  );
}
