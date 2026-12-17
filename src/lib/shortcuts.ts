// Keyboard shortcuts for the desktop layout. Pure: the caller maps the result onto the stores.
import type { DrawingType } from '../types';

/** Alt+letter → drawing tool (the caller reads the letter from e.code, since Alt types symbols on a Mac) */
export const TOOL_KEYS: Record<string, DrawingType> = {
  h: 'hline',
  t: 'trend',
  y: 'ray',
  v: 'vline',
  r: 'rect',
  f: 'fib',
  e: 'elliott',
  c: 'abc',
  i: 'triangle',
  x: 'wxy',
  m: 'measure',
  q: 'prange',
  l: 'long',
  n: 'text',
  w: 'arrow',
  p: 'channel',
  g: 'fibext',
  s: 'short',
  b: 'brush',
};

export type Shortcut =
  | { kind: 'search' }
  | { kind: 'escape' }
  | { kind: 'delete' }
  | { kind: 'undo' }
  | { kind: 'redo' }
  | { kind: 'copy' }
  | { kind: 'paste' }
  | { kind: 'help' }
  | { kind: 'tf'; index: number }
  | { kind: 'tab'; index: number }
  | { kind: 'tool'; tool: DrawingType }
  | { kind: 'alert' }
  | { kind: 'fit' }
  | { kind: 'fullscreen' }
  | { kind: 'snapshot' };

export interface KeyInput {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  /** focus is in a text field: only Escape counts */
  editable: boolean;
}

export const SHORTCUT_HELP: [string, string][] = [
  ['/ หรือ Ctrl+K', 'ค้นหาหุ้น'],
  ['1 – 9', 'เปลี่ยน timeframe'],
  ['Alt+1 – 5', 'สลับหมวด พอร์ต / ตลาด / กราฟ / แจ้งเตือน / ตั้งค่า'],
  ['Alt+H / T / Y / V', 'วาด แนวนอน / เทรนด์ / ต่อยาว / แนวตั้ง'],
  ['Alt+R / F / M / Q', 'วาด กรอบโซน / Fibonacci / วัดระยะ / ช่วงราคา'],
  ['Alt+E / C', 'วาดคลื่น 1–5 / A–B–C'],
  ['Alt+I / X', 'วาด Triangle A–E / คลื่นผสม W–X–Y'],
  ['Alt+L / S', 'แผนซื้อ (Long) / แผนขาย (Short)'],
  ['Alt+N / W / P / G', 'ข้อความ / ลูกศร / ช่องขนาน / Fib ต่อขยาย'],
  ['Alt+B', 'ปากกา วาดอิสระ'],
  ['Alt+A', 'ตั้งเตือนที่ราคาปัจจุบัน'],
  ['.', 'พอดีจอ (ราคา + เวลา)'],
  ['Shift+F', 'เต็มจอ'],
  ['Ctrl+Alt+S', 'บันทึกภาพกราฟ'],
  ['Delete', 'ลบเส้นที่เลือก'],
  ['Ctrl+Z', 'ย้อนกลับ (วาด / ย้าย / แก้ / ลบเส้น)'],
  ['Ctrl+Y หรือ Ctrl+Shift+Z', 'ทำซ้ำ'],
  ['Ctrl+C / Ctrl+V', 'คัดลอก / วางเส้นที่เลือก'],
  ['Shift ขณะวาด', 'ล็อกมุมเส้น 0° / 45° / 90°'],
  ['Ctrl ขณะวาด', 'สลับแม่เหล็กชั่วคราว'],
  ['ดับเบิลคลิกเส้น', 'เปิดรูปแบบเส้น'],
  ['Esc', 'ปิดหน้าต่าง / เลิกวาด / เลิกเลือก'],
  ['?', 'คีย์ลัดทั้งหมด'],
];

export function shortcutFor(e: KeyInput): Shortcut | null {
  if (e.key === 'Escape') return { kind: 'escape' };
  if (e.editable) return null;
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (mod && e.altKey && key === 's') return { kind: 'snapshot' };
  if (mod && !e.altKey) {
    if (key === 'k') return { kind: 'search' };
    if (key === 'z') return { kind: e.shiftKey ? 'redo' : 'undo' };
    if (key === 'y') return { kind: 'redo' };
    if (key === 'c') return { kind: 'copy' };
    if (key === 'v') return { kind: 'paste' };
    return null;
  }
  const digit = /^[1-9]$/.test(e.key) ? Number(e.key) - 1 : null;
  if (e.altKey) {
    if (digit != null) return digit < 5 ? { kind: 'tab', index: digit } : null;
    if (key === 'a') return { kind: 'alert' };
    return TOOL_KEYS[key] ? { kind: 'tool', tool: TOOL_KEYS[key] } : null;
  }
  if (e.shiftKey && key === 'f') return { kind: 'fullscreen' };
  if (key === '.') return { kind: 'fit' };
  if (digit != null) return { kind: 'tf', index: digit };
  if (key === '/') return { kind: 'search' };
  if (key === '?') return { kind: 'help' };
  if (key === 'Delete' || key === 'Backspace') return { kind: 'delete' };
  return null;
}
