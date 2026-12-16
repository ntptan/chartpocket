// Keyboard shortcuts for the desktop layout. Pure: the caller maps the result onto the stores.

export type Shortcut =
  | { kind: 'search' }
  | { kind: 'escape' }
  | { kind: 'delete' }
  | { kind: 'undo' }
  | { kind: 'help' }
  | { kind: 'tf'; index: number }
  | { kind: 'tab'; index: number };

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
  ['Delete', 'ลบเส้นที่เลือก'],
  ['Ctrl+Z', 'ย้อนกลับเส้นล่าสุด'],
  ['Esc', 'ปิดหน้าต่าง / เลิกวาด / เลิกเลือก'],
  ['?', 'คีย์ลัดทั้งหมด'],
];

export function shortcutFor(e: KeyInput): Shortcut | null {
  if (e.key === 'Escape') return { kind: 'escape' };
  if (e.editable) return null;
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (mod && !e.altKey) {
    if (key === 'k') return { kind: 'search' };
    if (key === 'z' && !e.shiftKey) return { kind: 'undo' };
    return null;
  }
  const digit = /^[1-9]$/.test(e.key) ? Number(e.key) - 1 : null;
  if (e.altKey) return digit != null && digit < 5 ? { kind: 'tab', index: digit } : null;
  if (digit != null) return { kind: 'tf', index: digit };
  if (key === '/') return { kind: 'search' };
  if (key === '?') return { kind: 'help' };
  if (key === 'Delete' || key === 'Backspace') return { kind: 'delete' };
  return null;
}
