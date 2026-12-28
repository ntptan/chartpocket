import { Component, type ReactNode } from 'react';
import { logError } from '../../lib/errorLog';

/** Shows a way out instead of a white screen when a page throws while rendering. */
export class ErrorBoundary extends Component<{ children: ReactNode; place: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(err: unknown) {
    logError(err, this.props.place);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-bg p-6 text-center">
        <p className="font-semibold">หน้านี้เกิดข้อผิดพลาด</p>
        <p className="text-sm text-muted">ข้อมูลของคุณไม่หาย · ระบบบันทึกปัญหาไว้ให้แก้แล้ว</p>
        <div className="flex gap-2">
          <button className="btn-ghost min-h-11" onClick={() => this.setState({ failed: false })}>
            ลองอีกครั้ง
          </button>
          <button className="btn-primary min-h-11" onClick={() => location.reload()}>
            โหลดแอปใหม่
          </button>
        </div>
      </div>
    );
  }
}
