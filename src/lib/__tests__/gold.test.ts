import { describe, expect, it } from 'vitest';
import { parseGold } from '../../../supabase/functions/_shared/yahoo';

const html = `<div><span>ทองคำแท่ง</span><span>96.5%</span></div><div><span>รับซื้อ</span><span class="x">57,300.00</span></div><div><span>ขายออก</span><span>57,500.00</span></div><span>-50</span><span>เทียบกับวันก่อนหน้า</span><span>+</span><span>250</span><span>ทองรูปพรรณ</span> ราคาทองตามประกาศ สมาคมค้าทองคำ ประจำวันที่ 31/12/2569 เวลา 17:18 (ครั้งที่ 35)`;

describe('parseGold', () => {
  it('reads bar prices, the daily change and the Bangkok time', () => {
    expect(parseGold(html)).toEqual({ bid: 57300, ask: 57500, change: 250, time: Date.UTC(2026, 11, 31, 10, 18) / 1000 });
  });
  it('negative change, and rejects junk', () => {
    expect(parseGold(html.replace('<span>+</span>', '<span>-</span>'))?.change).toBe(-250);
    expect(parseGold('<p>ทองคำแท่ง 96.5% รับซื้อ 12 ขายออก 10</p>')).toBeNull();
    expect(parseGold('nothing')).toBeNull();
  });
});
