# Desktop Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** layout สำหรับคอม (≥1024px) แบบในสเปก โดยมือถือไม่เปลี่ยน
**Architecture:** Tailwind `lg:` + hook `useDesktop()` (matchMedia `(min-width: 1024px)`) ใน component เดิม · component ใหม่ SideNav / WatchPanel / DrawRail · คีย์ลัดใน `lib/hooks/useShortcuts.ts` (pure `shortcutFor(e)` + test)
**Tech Stack:** React 18, Tailwind v4, Zustand v5, vitest, Playwright
**Spec:** docs/superpowers/specs/2026-12-16-desktop-layout-design.md

## Global Constraints
- breakpoint เดียว `lg` = 1024px; ทุก style ใหม่อยู่หลัง `lg:` หรือ `useDesktop()` — มือถือเหมือนเดิม
- ห้ามบัง attribution logo มุมล่างซ้ายกราฟ · touch target เดิมคงไว้
- ข้อความ UI ภาษาไทย

## Review Focus
- หน้าต่างกว้าง 1023 ↔ 1024 (ย่อ/ขยายหน้าต่าง): layout สลับทันที กราฟ resize ไม่ค้าง → ChartView ใช้ ResizeObserver อยู่แล้ว ตรวจด้วย Playwright setViewportSize
- คีย์ลัดตอนพิมพ์ในช่อง input/textarea/select: ต้องไม่ทำงาน → test `shortcutFor` คืน null เมื่อ target เป็นช่องพิมพ์
- Delete ตอนไม่มีเส้นเลือก / ตอน dialog เปิด: ไม่ทำอะไร
- รายการติดตามว่าง: WatchPanel บอกให้กด ☆
- มือถือ 390×844 ต้องเหมือนเดิม → ถ่ายภาพเทียบก่อน/หลัง

### Task 1: useDesktop + shortcuts (pure + test)
**Files:** Create `src/lib/hooks/useDesktop.ts`, `src/lib/shortcuts.ts`, `src/lib/__tests__/shortcuts.test.ts`
**Produces:** `useDesktop(): boolean`; `shortcutFor(e: {key, ctrlKey, metaKey, altKey, shiftKey, targetTag?: string, editable?: boolean}): Shortcut | null`, `Shortcut = {kind:'search'}|{kind:'escape'}|{kind:'delete'}|{kind:'undo'}|{kind:'tf', index:number}|{kind:'tab', index:number}|{kind:'help'}`
- [ ] tests: '/'→search; ctrl+k / meta+k→search; 'Escape'→escape; 'Delete','Backspace'→delete; ctrl+z→undo; '3'→tf 2; alt+'2'→tab 1; '?'→help; editable target → null (ยกเว้น Escape); 'a'→null
- [ ] implement, run `npx vitest run src/lib/__tests__/shortcuts.test.ts` PASS

### Task 2: Shell — SideNav, dialog, Page
**Files:** Create `src/components/layout/SideNav.tsx`; Modify `App.tsx`, `BottomNav.tsx` (`lg:hidden`), `BottomSheet.tsx` (BottomSheet + Confirm กลางจอบน lg), `Page.tsx` (max-w 1120 กลาง), `styles/index.css` (hover/cursor/scrollbar บน `@media (hover:hover)`)
- [ ] App: `.app` เป็น `lg:flex-row`; SideNav ซ้าย (lg only); คีย์ลัดเชื่อม store (search→open('search'), escape→close/setTool(null)/select(null), delete→remove selected, undo→undo(symbol), tf→setTf(TIMEFRAMES[i]), tab→goTab(TABS[i]), help→dialog รายการคีย์ลัด)
- [ ] Playwright 1440×900 + 390×844 screenshots

### Task 3: Chart desk — DrawRail + WatchPanel
**Files:** Create `src/components/chart/DrawRail.tsx`, `src/components/markets/WatchPanel.tsx`; Modify `App.tsx`, `store/settingsStore.ts` (`deskWatch: boolean` default true)
- [ ] DrawRail: ปุ่มจาก `TOOLS` (DrawSheet export), แม่เหล็ก, ช่วยนับคลื่น, ซ่อน, เปิดรายการเส้น (open('draw')) — แสดงเฉพาะ tab chart บน lg
- [ ] WatchPanel: watchlist symbols → ราคา, %, Sparkline, คลิก showChart, ปุ่มยุบ; ว่าง → ข้อความ
- [ ] Playwright: คลิกรายการใน WatchPanel เปลี่ยนสัญลักษณ์ในหัวกราฟ

### Task 4: Pages multi-column
**Files:** Modify `PortfolioSheet.tsx`, `MarketsPage.tsx`, `AlertsSheet.tsx`, `SettingsSheet.tsx`
- [ ] ใส่ `lg:grid` คอลัมน์ตามโครงสร้างหน้า · Playwright ภาพแต่ละหน้า 1440×900

### Task 5: Finish
- [ ] build + vitest + eslint · CLAUDE.md v1.10 · version 1.10.0 · commit · push branch + main · เช็ก Deploy
