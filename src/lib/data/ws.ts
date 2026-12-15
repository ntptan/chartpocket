// Reconnecting WebSocket with exponential backoff (1s → 30s)
// and automatic pause while the page is hidden (mobile background).

export interface RwsOptions {
  url: () => string;
  onOpen?: (ws: WebSocket) => void;
  onMessage: (data: unknown) => void;
  onStatus?: (s: 'connecting' | 'open' | 'closed') => void;
  /** close the socket while the tab is hidden (default true) */
  pauseWhenHidden?: boolean;
}

export class ReconnectingWS {
  private ws: WebSocket | null = null;
  private retry = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private paused = false;
  private readonly onVis = () => this.handleVisibility();

  constructor(private readonly opts: RwsOptions) {
    if (opts.pauseWhenHidden !== false && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVis);
      this.paused = document.visibilityState === 'hidden';
    }
    if (!this.paused) this.connect();
  }

  send(obj: unknown): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(obj));
  }

  get isOpen(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  close(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    document.removeEventListener('visibilitychange', this.onVis);
    this.ws?.close();
    this.ws = null;
  }

  /** force a fresh connection (e.g. after credentials change) */
  reconnect(): void {
    this.ws?.close();
  }

  private connect(): void {
    if (this.stopped || this.paused) return;
    this.opts.onStatus?.('connecting');
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.opts.url());
    } catch {
      this.schedule();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.opts.onStatus?.('open');
      this.opts.onOpen?.(ws);
    };
    ws.onmessage = (ev) => {
      try {
        this.opts.onMessage(JSON.parse(typeof ev.data === 'string' ? ev.data : ''));
      } catch {
        /* ignore malformed frames */
      }
    };
    ws.onclose = () => {
      if (this.ws === ws) this.ws = null;
      this.opts.onStatus?.('closed');
      this.schedule();
    };
    ws.onerror = () => ws.close();
  }

  private schedule(): void {
    if (this.stopped || this.paused) return;
    const delay = Math.min(30_000, 1000 * 2 ** this.retry) * (0.8 + Math.random() * 0.4);
    this.retry++;
    this.timer = setTimeout(() => this.connect(), delay);
  }

  private handleVisibility(): void {
    if (document.visibilityState === 'hidden') {
      this.paused = true;
      if (this.timer) clearTimeout(this.timer);
      this.ws?.close();
    } else if (this.paused) {
      this.paused = false;
      this.retry = 0;
      this.connect();
    }
  }
}
